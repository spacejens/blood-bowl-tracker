import type {
  ImportError,
  TpCompetitionAward,
} from '@blood-bowl-tracker/api-contract';
import {
  CompetitionGroupsService,
  TrophiesService,
  TrophyAwardsService,
} from '@blood-bowl-tracker/game-data';
import {
  ImportResultService,
  UpsertRecorderService,
} from '@blood-bowl-tracker/import-shared';
import { Injectable } from '@nestjs/common';

import { TpAwardTeamEraService } from './tp-award-team-era.service';
import type { UpsertedTpCompetition } from './tp-competition-upsert.service';

/** Options for {@link TpCompetitionTrophyAwardsService.importAwards}. */
export interface ImportTpTrophyAwardsOptions {
  competition: UpsertedTpCompetition;
  /** The competition's parsed awards; empty for one with none yet. */
  awards: TpCompetitionAward[];
  /** Each linked participant's team era id, by TP roster id. */
  teamEraIdsByRosterId: ReadonlyMap<string, number>;
  errors: ImportError[];
}

/** What every award row of one import shares. */
interface AwardContext {
  competition: UpsertedTpCompetition;
  groupName: string;
  teamEraIdsByRosterId: ReadonlyMap<string, number>;
  /** Each trophy key already looked up, failures included (undefined). */
  trophyIdsByKey: Map<string, number | undefined>;
  /** Per already-unresolvable key, how many further rows were dropped. */
  droppedRowCountsByKey: Map<string, number>;
  errors: ImportError[];
}

@Injectable()
export class TpCompetitionTrophyAwardsService {
  constructor(
    private readonly competitionGroups: CompetitionGroupsService,
    private readonly trophies: TrophiesService,
    private readonly trophyAwards: TrophyAwardsService,
    private readonly importResults: ImportResultService,
    private readonly recorder: UpsertRecorderService,
    private readonly awardTeamEra: TpAwardTeamEraService,
  ) {}

  /**
   * Records the competition's awards as team awards (`playerId: null`): TP
   * records no individual player awards. A trophy is resolved, never
   * created. The lookup key is `${disambiguator}-${groupName}`, because TP's
   * raw `awardType` codes are not globally unique: the same code means a
   * different trophy in a different competition group. The disambiguator is
   * the award's own `name` where it has one (Best Stunty and Wooden Spoon
   * share a numeric code), else the numeric code. The group name comes from
   * the competition's own curated group. An award's team is found among the
   * linked participants by its roster id, its fallback id, or the team either
   * id resolves to; one with no such participant is skipped with an error
   * naming both ids, and a failed team lookup records an error for its award
   * only. An unresolvable key is reported once, and its further
   * rows are summarized in one error at the end. Resolves the number of award
   * rows written.
   */
  async importAwards({
    competition,
    awards,
    teamEraIdsByRosterId,
    errors,
  }: ImportTpTrophyAwardsOptions): Promise<number> {
    if (awards.length === 0) {
      return 0;
    }
    const groups = await this.competitionGroups.listAllForApi();
    const groupName = groups.find(
      (group) => group.id === competition.competitionGroupId,
    )?.name;
    if (groupName === undefined) {
      errors.push(
        this.importResults.error({
          item: { competition: competition.competitionTpId },
          message: `Skipping trophy awards for competition ${competition.competitionTpId}: its competition group ${competition.competitionGroupId} is not in the curated competition-group catalog.`,
        }),
      );
      return 0;
    }
    const context: AwardContext = {
      competition,
      groupName,
      teamEraIdsByRosterId,
      trophyIdsByKey: new Map(),
      droppedRowCountsByKey: new Map(),
      errors,
    };
    let imported = 0;
    for (const award of awards) {
      if (await this.writeAward(award, context)) {
        imported += 1;
      }
    }
    for (const [key, droppedCount] of context.droppedRowCountsByKey) {
      errors.push(
        this.importResults.error({
          item: { trophy: key },
          message: `Skipped ${droppedCount} further award row(s) referencing the "${key}" trophy key: it could not be resolved (see the earlier error for this key).`,
        }),
      );
    }
    return imported;
  }

  /** Writes one award row when its team era and trophy resolve. */
  private async writeAward(
    award: TpCompetitionAward,
    context: AwardContext,
  ): Promise<boolean> {
    const { competition, errors } = context;
    // An empty name falls back to the numeric code, like a missing one.
    const label =
      award.name === undefined || award.name === ''
        ? award.awardType
        : award.name;
    const key = `${label}-${context.groupName}`;
    // Wrapped in an object so a failed lookup (recorded, then undefined) is
    // told apart from a lookup that found no participant.
    const lookup = await this.recorder.record({
      run: async () => ({
        teamEraId: await this.awardTeamEra.teamEraIdFor({
          award,
          competition,
          teamEraIdsByRosterId: context.teamEraIdsByRosterId,
        }),
      }),
      item: {
        competition: competition.competitionTpId,
        trophy: key,
        roster: award.rosterId,
      },
      errors,
      buildErrorMessage: (error) =>
        `Failed to find the team of the "${key}" award in competition ${competition.competitionTpId}: ${this.recorder.messageOf(error)}`,
    });
    if (lookup === undefined) {
      return false;
    }
    const { teamEraId } = lookup;
    if (teamEraId === undefined) {
      errors.push(
        this.importResults.error({
          item: { competition: competition.competitionTpId, trophy: key },
          message: `Skipping the "${key}" award in competition ${competition.competitionTpId}: roster ${award.rosterId}${award.fallbackRosterId === undefined ? '' : ` (or ${award.fallbackRosterId})`} is not a linked participant of the competition.`,
        }),
      );
      return false;
    }
    const trophyId = await this.resolveTrophyId(key, context);
    if (trophyId === undefined) {
      return false;
    }
    const awarded = await this.recorder.record({
      run: () =>
        this.trophyAwards.upsert({
          trophyId,
          competitionId: competition.competitionId,
          teamEraId,
          playerId: null,
        }),
      item: {
        competition: competition.competitionTpId,
        trophy: key,
        roster: award.rosterId,
      },
      errors,
      buildErrorMessage: (error) =>
        `Failed to record the "${key}" award in competition ${competition.competitionTpId}: ${this.recorder.messageOf(error)}`,
    });
    return awarded !== undefined;
  }

  /**
   * The curated trophy with this TP external id, memoized per import,
   * failures included. The first miss for a key records an error; every
   * later row with that key is counted instead of reported.
   */
  private async resolveTrophyId(
    key: string,
    context: AwardContext,
  ): Promise<number | undefined> {
    if (context.trophyIdsByKey.has(key)) {
      const known = context.trophyIdsByKey.get(key);
      if (known === undefined) {
        context.droppedRowCountsByKey.set(
          key,
          (context.droppedRowCountsByKey.get(key) ?? 0) + 1,
        );
      }
      return known;
    }
    const { competition } = context;
    const ref = await this.trophies.resolve({
      externalSystemId: competition.tpSystemId,
      externalId: key,
    });
    const trophyId = ref.found ? ref.id : undefined;
    if (trophyId === undefined) {
      context.errors.push(
        this.importResults.error({
          item: { competition: competition.competitionTpId, trophy: key },
          message: `Skipping the "${key}" award in competition ${competition.competitionTpId}: no curated trophy has the TP external id "${key}".`,
        }),
      );
    }
    context.trophyIdsByKey.set(key, trophyId);
    return trophyId;
  }
}
