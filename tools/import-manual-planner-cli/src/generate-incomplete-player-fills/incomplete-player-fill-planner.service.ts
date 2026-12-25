import type { PlayerStatus } from '@blood-bowl-tracker/domain-enums';
import { Injectable } from '@nestjs/common';

import type { TpFeedHistoryReport } from '../read-tp-feed-history/tp-feed-history-index.service';
import type { TpRosterSnapshotVariant } from '../read-tp-roster-snapshots/tp-roster-snapshots.schema';
import type { AdvancementStageInput } from './advancement-fill-stage.service';
import { AdvancementFillStageService } from './advancement-fill-stage.service';
import { CharacteristicValidityService } from './characteristic-validity.service';
import { FeedPlayerMatcherService } from './feed-player-matcher.service';
import { FillEntryBuilderService } from './fill-entry-builder.service';
import type {
  AdvancementCostRow,
  CandidateRow,
  EraRulesSetRow,
  FeedMatch,
  FillEntry,
  FillPlan,
  FillPlannerInput,
  FillReport,
  FillStage,
  PositionAccessRow,
  PositionProfile,
  PositionRulesSetRow,
  PositionSkillRow,
  SkillCategoryRow,
  SkillNameRow,
  SkipReason,
  StageDecision,
  StatReductionEventRow,
  StoredAdvancementRow,
  TeamCompetitionRow,
} from './fill-plan.types';
import {
  FREE_EXTRA_SKILL_NAMES,
  LONER_SKILL_NAME,
  SKIP_REASONS,
} from './fill-plan.types';
import { InjuryFillStageService } from './injury-fill-stage.service';
import { PositionProfileService } from './position-profile.service';
import type { TpPositionIdRow, TpSkillIdRow } from './snapshot-fill.types';
import {
  SnapshotFillStageService,
  type SnapshotStageInput,
} from './snapshot-fill-stage.service';

interface PlannerIndex {
  statReductionPlayerIds: Set<number>;
  deathPlayerIds: Set<number>;
  diedAtByPlayerId: Map<number, Date>;
  storedAdvancementsByPlayerId: Map<number, StoredAdvancementRow[]>;
  freeSkillRiskPlayerIds: Set<number>;
  ongoingTeamIds: Set<number>;
  positionRulesSetsByPositionEra: Map<string, PositionRulesSetRow[]>;
  positionSkillsByPositionRulesSetId: Map<number, PositionSkillRow[]>;
  eraRulesSetsByEraId: Map<number, EraRulesSetRow[]>;
  feedMatchByPlayerId: Map<number, FeedMatch>;
  skillNames: SkillNameRow[];
  skillCategories: SkillCategoryRow[];
  positionAccessByPositionId: Map<number, PositionAccessRow[]>;
  advancementCostsByEraId: Map<number, AdvancementCostRow[]>;
  statReductionsByPlayerId: Map<number, StatReductionEventRow[]>;
  teamCompetitionsByPlayerId: Map<number, TeamCompetitionRow[]>;
  bigGuyPositionEraKeys: Set<string>;
  lonerSkillIds: Set<number>;
  /** Undefined without snapshot evidence. */
  snapshotsByPlayerTpId: Map<string, TpRosterSnapshotVariant[]> | undefined;
  tpSkillIds: TpSkillIdRow[];
  tpPositionIdsByPositionId: Map<number, TpPositionIdRow[]>;
  attributedSkillIds: Set<number>;
}

type Decision = { entry: FillEntry; stage: FillStage } | { reason: SkipReason };

/** A candidate past the shared gates, with his stored total. */
interface Gated {
  candidate: CandidateRow;
  sppTotal: number;
  index: PlannerIndex;
}

/**
 * Plans the `incompletePlayerFills` entries for incomplete TP players whose
 * data can be proven, and reports everyone else by the first reason that
 * applies. Every candidate passes the shared gates (ongoing
 * competition, total stored, era priced); then:
 *
 * - a player the TP feed reports name goes to AdvancementFillStageService,
 *   with his stat reductions, which must certainly last when he has any;
 *   when his reports do not add up to the SPP he spent and roster snapshot
 *   evidence is loaded, SnapshotFillStageService may still prove him with
 *   the reports fixed in place (`feedWithSnapshot`);
 * - with roster snapshot evidence, a player the feed does not name whose
 *   total is at or above the cheapest advancement goes to
 *   SnapshotFillStageService, which reports a free-skill risk as
 *   `free-skill-risk`, as the feed stage does;
 * - a player whose total is below the cheapest advancement of his era, and
 *   with no free-skill risk, goes to InjuryFillStageService when stat
 *   reductions are recorded for him;
 * - a marked journeyman is filled only as one with no advancements, with
 *   `journeyman: true` and his starting Loner left to the server (see
 *   `journeyman`);
 * - otherwise he provably has no advancements, and is filled with his
 *   position's line and starting skills and his whole total unspent.
 *
 * A player the feed matcher cannot tell apart from another possible owner of
 * his reports is skipped, and a player the feed does not name is never taken
 * to have advanced unless his roster snapshots prove his advancements:
 * otherwise his total must be below the cheapest advancement, which proves
 * he has none.
 *
 * Pure decision logic, with no I/O; its collaborators are pure as well.
 */
@Injectable()
export class IncompletePlayerFillPlannerService {
  constructor(
    private readonly validity: CharacteristicValidityService,
    private readonly profiles: PositionProfileService,
    private readonly entries: FillEntryBuilderService,
    private readonly matcher: FeedPlayerMatcherService,
    private readonly advancementStage: AdvancementFillStageService,
    private readonly injuryStage: InjuryFillStageService,
    private readonly snapshotStage: SnapshotFillStageService,
  ) {}

  plan(input: FillPlannerInput): FillPlan {
    const feed =
      input.feed === undefined
        ? undefined
        : this.matcher.match({
            reports: input.feed,
            rosters: input.teamRosters,
            players: input.teamPlayers,
            pricing: {
              paidAdvancements: input.paidAdvancements,
              skillNames: input.skillNames,
              eraRulesSets: input.eraRulesSets,
              advancementCosts: input.advancementCosts,
              skillCategories: input.skillCategories,
              positionAccess: input.positionAccess,
            },
          });
    const index = this.index(
      input,
      feed?.byPlayer ?? new Map<number, FeedMatch>(),
    );
    const skipped = Object.fromEntries(
      SKIP_REASONS.map((reason) => [reason, { count: 0, players: [] }]),
    ) as unknown as FillReport['skipped'];
    const eligibleByStage: Record<FillStage, number> = {
      noAdvancement: 0,
      advancement: 0,
      injuryOnly: 0,
      snapshot: 0,
      feedWithSnapshot: 0,
    };
    let journeymenFilled = 0;
    const entries: FillEntry[] = [];
    const candidates = [...input.candidates].sort(
      (a, b) => Number(a.tpId) - Number(b.tpId) || this.compare(a.tpId, b.tpId),
    );
    for (const candidate of candidates) {
      const decision = this.decide(candidate, index);
      if ('entry' in decision) {
        entries.push(decision.entry);
        eligibleByStage[decision.stage] += 1;
        if (decision.entry.journeyman === true) {
          journeymenFilled += 1;
        }
      } else {
        skipped[decision.reason].count += 1;
        skipped[decision.reason].players.push(candidate.tpId);
      }
    }
    return {
      entries,
      report: {
        considered: candidates.length,
        eligible: entries.length,
        eligibleByStage,
        journeymenFilled,
        feed: feed?.summary ?? null,
        skipped,
      },
    };
  }

  private decide(candidate: CandidateRow, index: PlannerIndex): Decision {
    // His data is a moving target, and his stored total may understate his
    // real one while SPP adjustments estimate the competition in progress.
    if (index.ongoingTeamIds.has(candidate.teamId)) {
      return { reason: 'team-in-ongoing-competition' };
    }
    const sppTotal = candidate.sppTotal;
    if (sppTotal === null || sppTotal < 0) {
      return { reason: 'spp-missing' };
    }
    const cheapest = this.cheapestCost(
      index.eraRulesSetsByEraId.get(candidate.eraId) ?? [],
    );
    if (cheapest === undefined) {
      return { reason: 'era-unpriced' };
    }
    const gated: Gated = { candidate, sppTotal, index };
    if (candidate.isJourneyman) {
      return this.journeyman(gated, cheapest);
    }
    const match = index.feedMatchByPlayerId.get(candidate.playerId);
    if (match?.kind === 'ambiguous') {
      return { reason: 'feed-match-ambiguous' };
    }
    if (match?.kind === 'reports') {
      return this.feed(gated, match.reports);
    }
    if (sppTotal >= cheapest) {
      return index.snapshotsByPlayerTpId === undefined
        ? { reason: 'spp-too-high' }
        : this.staged(
            'snapshot',
            this.snapshotStage.decide(this.snapshotInput(gated)),
          );
    }
    if (this.freeSkillRisk(gated)) {
      return { reason: 'free-skill-risk' };
    }
    if (index.statReductionPlayerIds.has(candidate.playerId)) {
      return this.staged(
        'injuryOnly',
        this.injuryStage.decide({
          candidate,
          sppTotal,
          status: this.status(gated),
          reductions:
            index.statReductionsByPlayerId.get(candidate.playerId) ?? [],
          competitions:
            index.teamCompetitionsByPlayerId.get(candidate.playerId) ?? [],
          ...this.healing(gated),
          stored: this.stored(gated),
          profile: this.profile(candidate, index),
        }),
      );
    }
    return this.noAdvancement(gated);
  }

  /**
   * A marked journeyman, past the shared gates: filled only as one who has
   * not advanced. A Big Guy position is not a basic one a journeyman is
   * drawn from, and his stat reductions are not reconstructed, so either
   * skips him as `journeyman`. Feed reports naming him mean either that he
   * advanced, and so was recruited, or that the key names someone else, so
   * any feed match skips him as `feed-match-ambiguous`. His stored starting
   * Loner is not a gained free skill, so it is no free-skill risk.
   */
  private journeyman(gated: Gated, cheapest: number): Decision {
    const { candidate, sppTotal, index } = gated;
    if (
      index.bigGuyPositionEraKeys.has(
        `${candidate.positionId}|${candidate.eraId}`,
      )
    ) {
      return { reason: 'journeyman' };
    }
    if (index.feedMatchByPlayerId.has(candidate.playerId)) {
      return { reason: 'feed-match-ambiguous' };
    }
    if (sppTotal >= cheapest) {
      return { reason: 'spp-too-high' };
    }
    if (this.freeSkillRisk(gated)) {
      return { reason: 'free-skill-risk' };
    }
    if (index.statReductionPlayerIds.has(candidate.playerId)) {
      return { reason: 'journeyman' };
    }
    return this.noAdvancement(gated);
  }

  /**
   * A player the feed names. When his reports do not add up to the SPP he
   * spent, the feed may lack some of them; with snapshot evidence, the
   * snapshot stage tries his snapshot's gained skills with the reports
   * fixed in place. Anything else, or a snapshot that proves nothing, keeps
   * the feed stage's verdict.
   */
  private feed(gated: Gated, reports: TpFeedHistoryReport[]): Decision {
    const decision = this.advancementStage.decide(
      this.advancementInput(gated, reports),
    );
    if (
      'reason' in decision &&
      decision.reason === 'spp-does-not-add-up' &&
      gated.index.snapshotsByPlayerTpId !== undefined
    ) {
      const completed = this.snapshotStage.decide({
        ...this.snapshotInput(gated),
        feedReports: reports,
      });
      if ('entry' in completed) {
        return { entry: completed.entry, stage: 'feedWithSnapshot' };
      }
    }
    return this.staged('advancement', decision);
  }

  /** A player too low on SPP to have advanced, with no stat reduction. */
  private noAdvancement(gated: Gated): Decision {
    const { candidate, sppTotal, index } = gated;
    const found = this.profile(candidate, index);
    if (found === undefined) {
      return { reason: 'position-ambiguous' };
    }
    // A journeyman's Loner is the server's: left out of his entry and of
    // the check against what is stored.
    const profile = candidate.isJourneyman
      ? {
          ...found,
          skills: found.skills.filter(
            (skill) => !index.lonerSkillIds.has(skill.skillId),
          ),
        }
      : found;
    if (
      !this.validity.isValid({ line: profile.line, formats: profile.formats })
    ) {
      return { reason: 'invalid-characteristics' };
    }
    const line = profile.line;
    const stored = this.stored(gated).filter(
      (row) => !(candidate.isJourneyman && this.isStartingLoner(row)),
    );
    if (
      this.entries.contradicts({
        candidate,
        stored,
        profile,
        line,
        unspentSpp: sppTotal,
      })
    ) {
      return { reason: 'stored-data-contradicts' };
    }
    return {
      entry: this.entries.build({
        candidate,
        line,
        profile,
        sppTotal,
        unspentSpp: sppTotal,
        status: this.status(gated),
        advancements: [],
      }),
      stage: 'noAdvancement',
    };
  }

  private advancementInput(
    gated: Gated,
    reports: TpFeedHistoryReport[],
  ): AdvancementStageInput {
    return { ...this.stageInput(gated), reports };
  }

  private snapshotInput(gated: Gated): SnapshotStageInput {
    const { candidate, index } = gated;
    return {
      ...this.stageInput(gated),
      snapshot: index.snapshotsByPlayerTpId?.get(candidate.tpId),
      positionTpIds: (
        index.tpPositionIdsByPositionId.get(candidate.positionId) ?? []
      ).map((row) => row.tpPositionId),
      tpSkillIds: index.tpSkillIds,
      attributedSkillIds: index.attributedSkillIds,
    };
  }

  /** What both the feed and the snapshot stages read of him. */
  private stageInput(gated: Gated): Omit<AdvancementStageInput, 'reports'> {
    const { candidate, sppTotal, index } = gated;
    return {
      candidate,
      sppTotal,
      status: this.status(gated),
      hasStatReduction: index.statReductionPlayerIds.has(candidate.playerId),
      reductions: index.statReductionsByPlayerId.get(candidate.playerId) ?? [],
      competitions:
        index.teamCompetitionsByPlayerId.get(candidate.playerId) ?? [],
      ...this.healing(gated),
      freeSkillRisk: this.freeSkillRisk(gated),
      stored: this.stored(gated),
      profile: this.profile(candidate, index),
      skillNames: index.skillNames,
      rulesSetIds: (index.eraRulesSetsByEraId.get(candidate.eraId) ?? []).map(
        (row) => row.rulesSetId,
      ),
      costs: index.advancementCostsByEraId.get(candidate.eraId) ?? [],
      skillCategories: index.skillCategories,
      positionAccess:
        index.positionAccessByPositionId.get(candidate.positionId) ?? [],
    };
  }

  private staged(stage: FillStage, decision: StageDecision): Decision {
    return 'entry' in decision ? { entry: decision.entry, stage } : decision;
  }

  private stored(gated: Gated): StoredAdvancementRow[] {
    return (
      gated.index.storedAdvancementsByPlayerId.get(gated.candidate.playerId) ??
      []
    );
  }

  private status(gated: Gated): PlayerStatus {
    return this.entries.status(
      gated.candidate,
      gated.index.deathPlayerIds.has(gated.candidate.playerId),
    );
  }

  /**
   * What the lasting-injury proof reads besides his reductions and
   * competitions. A stored status other than dead contradicts a death
   * event, so no death time is handed on then.
   */
  private healing(gated: Gated): {
    rulesSetsNeverHeal: boolean[];
    diedAt: Date | undefined;
  } {
    const { candidate, index } = gated;
    const contradicted =
      candidate.status !== null && candidate.status !== 'dead';
    return {
      rulesSetsNeverHeal: (
        index.eraRulesSetsByEraId.get(candidate.eraId) ?? []
      ).map((row) => row.lastingInjuriesNeverHeal),
      diedAt: contradicted
        ? undefined
        : index.diedAtByPlayerId.get(candidate.playerId),
    };
  }

  /** An award of a trophy that grants a skill, or a stored gained free skill. */
  private freeSkillRisk(gated: Gated): boolean {
    return (
      gated.index.freeSkillRiskPlayerIds.has(gated.candidate.playerId) ||
      this.stored(gated).some((row) => this.isGainedFreeSkill(row))
    );
  }

  private profile(
    candidate: CandidateRow,
    index: PlannerIndex,
  ): PositionProfile | undefined {
    const rows =
      index.positionRulesSetsByPositionEra.get(
        `${candidate.positionId}|${candidate.eraId}`,
      ) ?? [];
    return this.profiles.resolve({
      rows,
      skills: rows.flatMap(
        (row) =>
          index.positionSkillsByPositionRulesSetId.get(
            row.positionRulesSetId,
          ) ?? [],
      ),
    });
  }

  /** Code-unit order, so the result does not depend on the runtime's locale. */
  private compare(a: string, b: string): number {
    if (a < b) {
      return -1;
    }
    return a > b ? 1 : 0;
  }

  /** Undefined when the era has no rules set, or one that prices nothing. */
  private cheapestCost(rows: EraRulesSetRow[]): number | undefined {
    const costs: number[] = [];
    for (const row of rows) {
      if (row.cheapestCost === null) {
        return undefined;
      }
      costs.push(row.cheapestCost);
    }
    return costs.length === 0 ? undefined : Math.min(...costs);
  }

  private isStartingLoner(row: StoredAdvancementRow): boolean {
    return row.source === 'starting' && row.skillName === LONER_SKILL_NAME;
  }

  private isGainedFreeSkill(row: StoredAdvancementRow): boolean {
    if (row.source === 'starting' || row.source === 'characteristic') {
      return false;
    }
    return row.isFreeExtra || FREE_EXTRA_SKILL_NAMES.has(row.skillName ?? '');
  }

  private index(
    input: FillPlannerInput,
    feed: Map<number, FeedMatch>,
  ): PlannerIndex {
    return {
      statReductionPlayerIds: new Set(input.statReductionPlayerIds),
      deathPlayerIds: new Set(input.deathPlayerIds),
      diedAtByPlayerId: new Map(
        input.deathTimes.map((row) => [row.playerId, row.diedAt]),
      ),
      storedAdvancementsByPlayerId: this.groupBy(
        input.storedAdvancements,
        (row) => row.playerId,
      ),
      freeSkillRiskPlayerIds: new Set(input.freeSkillRiskPlayerIds),
      ongoingTeamIds: new Set(input.ongoingTeamIds),
      positionRulesSetsByPositionEra: this.groupBy(
        input.positionRulesSets,
        (row) => `${row.positionId}|${row.eraId}`,
      ),
      positionSkillsByPositionRulesSetId: this.groupBy(
        input.positionSkills,
        (row) => row.positionRulesSetId,
      ),
      eraRulesSetsByEraId: this.groupBy(input.eraRulesSets, (row) => row.eraId),
      feedMatchByPlayerId: feed,
      skillNames: input.skillNames,
      skillCategories: input.skillCategories,
      positionAccessByPositionId: this.groupBy(
        input.positionAccess,
        (row) => row.positionId,
      ),
      advancementCostsByEraId: this.groupBy(
        input.advancementCosts,
        (row) => row.eraId,
      ),
      statReductionsByPlayerId: this.groupBy(
        input.statReductionEvents,
        (row) => row.playerId,
      ),
      teamCompetitionsByPlayerId: this.groupBy(
        input.teamCompetitions,
        (row) => row.playerId,
      ),
      bigGuyPositionEraKeys: new Set(
        input.bigGuyPositions.map((row) => `${row.positionId}|${row.eraId}`),
      ),
      lonerSkillIds: new Set(
        input.skillNames
          .filter((row) => row.skillName === LONER_SKILL_NAME)
          .map((row) => row.skillId),
      ),
      snapshotsByPlayerTpId:
        input.snapshots === undefined
          ? undefined
          : new Map(Object.entries(input.snapshots.players)),
      tpSkillIds: input.tpSkillIds,
      tpPositionIdsByPositionId: this.groupBy(
        input.tpPositionIds,
        (row) => row.positionId,
      ),
      attributedSkillIds: new Set(input.attributedSkillIds),
    };
  }

  private groupBy<T, K>(rows: readonly T[], key: (row: T) => K): Map<K, T[]> {
    const grouped = new Map<K, T[]>();
    for (const row of rows) {
      const group = grouped.get(key(row)) ?? [];
      group.push(row);
      grouped.set(key(row), group);
    }
    return grouped;
  }
}
