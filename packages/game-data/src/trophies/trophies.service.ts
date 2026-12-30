import type {
  ExternalId,
  ResolveResult,
  UpsertTrophy,
} from '@blood-bowl-tracker/api-contract';
import type { Db, Trophy } from '@blood-bowl-tracker/db';
import { DB, eq, trophies, trophyExternalIds } from '@blood-bowl-tracker/db';
import type { TrophyRecipientKind } from '@blood-bowl-tracker/domain-enums';
import { Inject, Injectable } from '@nestjs/common';

import { resolveByExternalIds } from '../shared/resolve-by-external-ids';
import { upsertByExternalIds } from '../shared/upsert-by-external-ids';
import { UpsertConflictError } from '../shared/upsert-conflict-error';
import { TrophyRuleCurationSyncService } from './trophy-rule-curation-sync.service';

export class TrophyUpsertConflictError extends UpsertConflictError {}

/**
 * Where a new trophy whose upsert states no `sortOrder` starts: team trophies
 * before player trophies, with room for curated values on either side. The
 * add_trophies_sort_order migration seeds existing rows with the same values.
 */
export const DEFAULT_TROPHY_SORT_ORDER: Readonly<
  Record<TrophyRecipientKind, number>
> = { team: 1000, player: 2000 };

@Injectable()
export class TrophiesService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly ruleCurationSync: TrophyRuleCurationSyncService,
  ) {}

  /**
   * Which trophy carries this exact curated name. Answers in the same
   * `{ found, id }` shape as every entity's external-id `resolve`, and for
   * the same reason: an unmatched name is an authoring typo in a curated
   * file, which the caller reports and skips, not a server fault.
   *
   * Exact and case-sensitive, unlike a case-insensitive prefix search — the
   * caller is quoting a name out of the curated catalog, not searching for one.
   *
   * Two rows sharing a name answers `{ found: false }` rather than picking
   * one arbitrarily: trophy names are not unique by construction (the same
   * name can be curated once per competition tier), so an ambiguous name is
   * exactly as unusable to the caller as an unknown one, and silently
   * awarding the wrong tier's trophy would be worse than reporting it.
   * `limit(2)` is all it takes to tell the two cases apart.
   */
  async resolveByName(name: string): Promise<ResolveResult> {
    const rows = await this.db
      .select({ id: trophies.id })
      .from(trophies)
      .where(eq(trophies.name, name))
      .limit(2);
    const trophy = rows.length === 1 ? rows.at(0) : undefined;
    return trophy === undefined
      ? { found: false }
      : { found: true, id: trophy.id };
  }

  /**
   * Resolve one external-id pair to the trophy that already declares it, or
   * `{ found: false }`. How an importer finds a curated trophy by the key its
   * source uses for it (TP's `${disambiguator}-${groupName}`) without ever
   * creating one: an unknown key is authored-data feedback the caller
   * reports, not a trophy to invent.
   */
  async resolve(externalId: ExternalId): Promise<ResolveResult> {
    const results = await resolveByExternalIds({
      db: this.db,
      externalIdTable: trophyExternalIds,
      ownerIdColumn: trophyExternalIds.trophyId,
      externalSystemIdColumn: trophyExternalIds.externalSystemId,
      externalIdColumn: trophyExternalIds.externalId,
      externalIds: [externalId],
    });
    return results.at(0) ?? { found: false };
  }

  /**
   * The trophy row's scalar rule columns and its junction-table event types
   * must commit or roll back together — a trophy left holding a new rule
   * kind beside a stale set of event-type rows from its old rule is an
   * inconsistent, half-migrated state. The rule-curation sync
   * (`TrophyRuleCurationSyncService`) therefore runs as `upsertByExternalIds`'
   * `afterUpsert` hook, inside the transaction that helper already opens,
   * rather than in a second one of its own. Handing the
   * sync to the helper this way — instead of opening an outer transaction
   * here and passing it down — also keeps the helper's lost-external-id-race
   * retry, which only it can safely own.
   */
  async upsert(
    data: UpsertTrophy,
  ): Promise<{ trophy: Trophy; created: boolean }> {
    const { row: trophy, created } = await upsertByExternalIds<
      typeof trophies,
      typeof trophyExternalIds
    >({
      db: this.db,
      entityTable: trophies,
      entityIdColumn: trophies.id,
      values: {
        name: data.name,
        recipientKind: data.recipientKind,
        description: data.description,
        competitionGroupId: data.competitionGroupId,
        leagueId: data.leagueId,
        awardRuleKind: data.awardRuleKind,
        awardProcedure: data.awardProcedure,
        awardRuleRole: data.awardRuleRole,
        awardRuleTieCutoff: data.awardRuleTieCutoff,
        awardRuleThreshold: data.awardRuleThreshold,
        awardRuleMeasure: data.awardRuleMeasure,
        grantsSkill: data.grantsSkill,
        acceptsNominations: data.acceptsNominations,
        nominatesSeasonLeaders: data.nominatesSeasonLeaders,
        sortOrder: data.sortOrder,
      },
      // Only a created trophy gets its recipient kind's starting position;
      // an update that states none leaves the stored one alone. A stated
      // sortOrder in `values` wins on insert too. An upsert that names no
      // recipient kind cannot create a trophy anyway (recipient_kind is NOT
      // NULL), so it has no starting value to supply.
      createOnlyValues: {
        sortOrder:
          data.recipientKind === undefined
            ? undefined
            : DEFAULT_TROPHY_SORT_ORDER[data.recipientKind],
      },
      externalIdTable: trophyExternalIds,
      ownerIdColumn: trophyExternalIds.trophyId,
      externalSystemIdColumn: trophyExternalIds.externalSystemId,
      externalIdColumn: trophyExternalIds.externalId,
      externalIds: data.externalIds,
      ConflictErrorClass: TrophyUpsertConflictError,
      entityLabelPlural: 'trophies',
      buildExternalIdRow: (trophyId, externalId) => ({
        trophyId,
        ...externalId,
      }),
      afterUpsert: (tx, row) => this.ruleCurationSync.sync(tx, row.id, data),
    });

    return { trophy, created };
  }
}
