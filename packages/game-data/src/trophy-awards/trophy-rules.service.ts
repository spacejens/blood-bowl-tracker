import type { Db } from '@blood-bowl-tracker/db';
import {
  and,
  asc,
  competitionGroups,
  competitions,
  DB,
  eq,
  externalSystems,
  inArray,
  or,
  positionExternalIds,
  trophies,
  trophyAwardRuleEligiblePositions,
  trophyAwardRuleExcludedMatchEventTypes,
  trophyAwardRuleMatchEventTypes,
} from '@blood-bowl-tracker/db';
import type {
  ActionType,
  ConsequenceType,
  TrophyAwardRuleKind,
} from '@blood-bowl-tracker/domain-enums';
import { NAME_EXTERNAL_SYSTEM_NAME } from '@blood-bowl-tracker/domain-enums';
import { Inject, Injectable } from '@nestjs/common';

import type {
  ComputableTrophyRule,
  CuratedTrophyRule,
  TrophyRuleEventTypes,
  TrophyRuleScope,
} from './trophy-rule-types';

/** An applicable trophy's rule of any kind, as read from `trophies`. */
type TrophyRuleRow = Omit<ComputableTrophyRule, 'awardRuleKind'> & {
  awardRuleKind: TrophyAwardRuleKind;
};

/** One curated event type. The database sets exactly one of the two types. */
interface EventTypeRow {
  trophyId: number;
  actionType: ActionType | null;
  consequenceType: ConsequenceType | null;
}

const EMPTY_TYPES: TrophyRuleEventTypes = {
  actionTypes: [],
  consequenceTypes: [],
};

/**
 * The award-rule kinds that can be computed from statistics. `direct_source`
 * comes from competition standings that are not stored, and `manual` is by
 * definition not derivable from statistics.
 */
const COMPUTABLE_KINDS = [
  'max_count',
  'max_spp_sum',
  'career_threshold',
] as const satisfies readonly ComputableTrophyRule['awardRuleKind'][];

/**
 * Reads the trophy rules that apply to a competition, with what each counts
 * and who may win it. Awarding trophies and nominating their leaders both
 * start from here.
 */
@Injectable()
export class TrophyRulesService {
  constructor(@Inject(DB) private readonly db: Db) {}

  /** Whose trophies apply to the competition; undefined if it is unknown. */
  async findScope(competitionId: number): Promise<TrophyRuleScope | undefined> {
    const rows = await this.db
      .select({
        competitionGroupId: competitions.competitionGroupId,
        leagueId: competitionGroups.leagueId,
      })
      .from(competitions)
      .innerJoin(
        competitionGroups,
        eq(competitionGroups.id, competitions.competitionGroupId),
      )
      .where(eq(competitions.id, competitionId));
    return rows.at(0);
  }

  /**
   * The computable rules of the trophies curated for the competition group, or
   * for the whole league, in the trophies' sort order.
   */
  async findComputable(
    scope: TrophyRuleScope,
    { nominatingLeaders }: { nominatingLeaders: boolean } = {
      nominatingLeaders: false,
    },
  ): Promise<ComputableTrophyRule[]> {
    const rows: TrophyRuleRow[] = await this.db
      .select({
        id: trophies.id,
        name: trophies.name,
        awardRuleKind: trophies.awardRuleKind,
        awardRuleRole: trophies.awardRuleRole,
        awardRuleTieCutoff: trophies.awardRuleTieCutoff,
        awardRuleThreshold: trophies.awardRuleThreshold,
        awardRuleMeasure: trophies.awardRuleMeasure,
      })
      .from(trophies)
      .where(
        and(
          or(
            eq(trophies.competitionGroupId, scope.competitionGroupId),
            eq(trophies.leagueId, scope.leagueId),
          ),
          inArray(trophies.awardRuleKind, COMPUTABLE_KINDS),
          nominatingLeaders
            ? eq(trophies.nominatesSeasonLeaders, true)
            : undefined,
        ),
      )
      .orderBy(asc(trophies.sortOrder), asc(trophies.name));
    return rows.filter((row) => this.isComputable(row));
  }

  /**
   * Each rule, in the order given, with its curated event types and position
   * restriction. A fixed number of queries, however many rules there are.
   * `rules` must not be empty.
   */
  async loadCurations(
    rules: readonly ComputableTrophyRule[],
  ): Promise<CuratedTrophyRule[]> {
    const trophyIds = rules.map((rule) => rule.id);
    const included = await this.db
      .select({
        trophyId: trophyAwardRuleMatchEventTypes.trophyId,
        actionType: trophyAwardRuleMatchEventTypes.actionType,
        consequenceType: trophyAwardRuleMatchEventTypes.consequenceType,
      })
      .from(trophyAwardRuleMatchEventTypes)
      .where(
        and(
          inArray(trophyAwardRuleMatchEventTypes.trophyId, trophyIds),
          eq(trophyAwardRuleMatchEventTypes.removed, false),
        ),
      );
    const excluded = await this.db
      .select({
        trophyId: trophyAwardRuleExcludedMatchEventTypes.trophyId,
        actionType: trophyAwardRuleExcludedMatchEventTypes.actionType,
        consequenceType: trophyAwardRuleExcludedMatchEventTypes.consequenceType,
      })
      .from(trophyAwardRuleExcludedMatchEventTypes)
      .where(
        and(
          inArray(trophyAwardRuleExcludedMatchEventTypes.trophyId, trophyIds),
          eq(trophyAwardRuleExcludedMatchEventTypes.removed, false),
        ),
      );
    const eligibleByTrophy = await this.resolveEligiblePositions(trophyIds);
    const includedByTrophy = this.groupEventTypes(included);
    const excludedByTrophy = this.groupEventTypes(excluded);
    return rules.map((rule) => ({
      rule,
      curation: {
        types: includedByTrophy.get(rule.id) ?? EMPTY_TYPES,
        excludedTypes: excludedByTrophy.get(rule.id) ?? EMPTY_TYPES,
        // `undefined`, not `[]`, for a trophy with no curated restriction:
        // the two mean opposite things to the rule services.
        eligiblePositionIds: eligibleByTrophy.get(rule.id),
      },
    }));
  }

  /** Repeats the query's own filter, which the row type cannot express. */
  private isComputable(row: TrophyRuleRow): row is ComputableTrophyRule {
    const computableKinds: readonly TrophyAwardRuleKind[] = COMPUTABLE_KINDS;
    return computableKinds.includes(row.awardRuleKind);
  }

  /**
   * Which `positions` rows each trophy restricts its candidates to, keyed by
   * trophy id. A trophy absent from the map curates no restriction at all and
   * is therefore unrestricted; a trophy present with an EMPTY list curates one
   * whose ids match no position, which awards nothing rather than silently
   * widening back to every player (see `TrophyRulePositionFilterService.build`).
   *
   * Two queries, not two per trophy: the curated rows first, then one lookup
   * translating every distinct `Name`-system external id they mention into
   * position ids. Restricting to the `Name` system matters — the same string
   * could exist as some source system's own id for an unrelated position. See
   * the `trophy_award_rule_eligible_positions` table comment for why the
   * restriction is curated as that id rather than as a foreign key.
   */
  private async resolveEligiblePositions(
    trophyIds: readonly number[],
  ): Promise<Map<number, number[]>> {
    const curated = await this.db
      .select({
        trophyId: trophyAwardRuleEligiblePositions.trophyId,
        positionNameExternalId:
          trophyAwardRuleEligiblePositions.positionNameExternalId,
      })
      .from(trophyAwardRuleEligiblePositions)
      .where(
        and(
          inArray(trophyAwardRuleEligiblePositions.trophyId, trophyIds),
          eq(trophyAwardRuleEligiblePositions.removed, false),
        ),
      );
    if (curated.length === 0) {
      return new Map();
    }

    const nameIds = [
      ...new Set(curated.map((row) => row.positionNameExternalId)),
    ];
    const resolved = await this.db
      .select({
        positionId: positionExternalIds.positionId,
        externalId: positionExternalIds.externalId,
      })
      .from(positionExternalIds)
      .innerJoin(
        externalSystems,
        eq(externalSystems.id, positionExternalIds.externalSystemId),
      )
      .where(
        and(
          eq(externalSystems.name, NAME_EXTERNAL_SYSTEM_NAME),
          inArray(positionExternalIds.externalId, nameIds),
        ),
      );
    const positionIdsByNameId = new Map<string, number[]>();
    for (const row of resolved) {
      const ids = positionIdsByNameId.get(row.externalId) ?? [];
      ids.push(row.positionId);
      positionIdsByNameId.set(row.externalId, ids);
    }

    const byTrophy = new Map<number, number[]>();
    for (const row of curated) {
      const ids = byTrophy.get(row.trophyId) ?? [];
      // A curated id matching no position contributes nothing, leaving the
      // trophy's list shorter — possibly empty, which is the safe direction.
      ids.push(...(positionIdsByNameId.get(row.positionNameExternalId) ?? []));
      byTrophy.set(row.trophyId, ids);
    }
    return byTrophy;
  }

  /** Folds curated rows into one `TrophyRuleEventTypes` per trophy. */
  private groupEventTypes(
    rows: readonly EventTypeRow[],
  ): Map<number, TrophyRuleEventTypes> {
    const byTrophy = new Map<
      number,
      { actionTypes: ActionType[]; consequenceTypes: ConsequenceType[] }
    >();
    for (const row of rows) {
      const entry = byTrophy.get(row.trophyId) ?? {
        actionTypes: [],
        consequenceTypes: [],
      };
      if (row.actionType !== null) {
        entry.actionTypes.push(row.actionType);
      }
      if (row.consequenceType !== null) {
        entry.consequenceTypes.push(row.consequenceType);
      }
      byTrophy.set(row.trophyId, entry);
    }
    return byTrophy;
  }
}
