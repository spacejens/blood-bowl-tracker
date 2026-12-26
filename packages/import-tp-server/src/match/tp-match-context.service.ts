import type { ImportError } from '@blood-bowl-tracker/api-contract';
import type { CompetitionType } from '@blood-bowl-tracker/domain-enums';
import { TP_EXTERNAL_SYSTEM } from '@blood-bowl-tracker/domain-enums';
import {
  CompetitionsService,
  ExternalSystemsService,
  TeamsService,
} from '@blood-bowl-tracker/game-data';
import {
  ImportResultService,
  UpsertRecorderService,
} from '@blood-bowl-tracker/import-shared';
import type { TpMatch } from '@blood-bowl-tracker/parse-tp';
import { TpIdShapeService } from '@blood-bowl-tracker/parse-tp';
import { Injectable } from '@nestjs/common';

/** What every write of one match import needs, resolved once up front. */
export interface TpMatchContext {
  tpSystemId: number;
  competitionId: number;
  /** TP's id of the competition: its external id under the TP system. */
  competitionTpId: number;
  /** The competition's type: cups never get a season playoff category. */
  competitionType: CompetitionType;
  /** The competition's era: the era both teams played the match in. */
  eraId: number;
  homeTeamEraId: number;
  awayTeamEraId: number;
  /**
   * The old numeric TP ids the home team's row stores, when TP names the
   * team by UUID; empty for a team TP names by numeric id.
   */
  homeTeamLegacyTpIds: string[];
  /** Like `homeTeamLegacyTpIds`, for the away team. */
  awayTeamLegacyTpIds: string[];
}

/** What of a match its context is resolved from, played or not. */
export type TpMatchTeams = Pick<
  TpMatch,
  | 'id'
  | 'homeTeamTpId'
  | 'awayTeamTpId'
  | 'homeTeamLegacyTpId'
  | 'awayTeamLegacyTpId'
>;

/** Options for {@link TpMatchContextService.resolve}. */
export interface ResolveMatchContextOptions {
  match: TpMatchTeams;
  competitionTpId: number;
  errors: ImportError[];
}

/** One value for each side of a match. */
interface MatchSides<T> {
  home: T;
  away: T;
}

/** The TP ids a match names one of its teams by. */
interface TeamTpIds {
  id: string;
  /** The old numeric id, when the match names one. */
  legacyId: string | undefined;
}

@Injectable()
export class TpMatchContextService {
  constructor(
    private readonly externalSystems: ExternalSystemsService,
    private readonly competitions: CompetitionsService,
    private readonly teams: TeamsService,
    private readonly importResults: ImportResultService,
    private readonly recorder: UpsertRecorderService,
    private readonly ids: TpIdShapeService,
  ) {}

  /**
   * Upserts TP's external system, then resolves the match's competition by
   * its TP id (for its database id, type and era) and each participating
   * team by its TP roster id to its team era in that era; a team TP names
   * by UUID that is not found by it is looked up again by its old numeric
   * id, when the match names one, since a team stored before TP gave it a UUID is known
   * by that id until its roster is imported again. A team TP names by UUID
   * also carries the old numeric ids its row stores. A match file
   * carries no competition of its own, so the caller names it. The
   * competition and both teams must already be imported; anything that
   * cannot be resolved records one error and resolves nothing.
   */
  async resolve({
    match,
    competitionTpId,
    errors,
  }: ResolveMatchContextOptions): Promise<TpMatchContext | undefined> {
    const tpSystem = await this.recorder.record({
      run: () => this.externalSystems.upsert(TP_EXTERNAL_SYSTEM),
      item: { externalSystems: [TP_EXTERNAL_SYSTEM.name] },
      errors,
      buildErrorMessage: (error) => this.recorder.messageOf(error),
    });
    if (tpSystem === undefined) {
      return undefined;
    }
    const tpSystemId = tpSystem.system.id;

    const competitionRef = await this.competitions.resolve({
      externalSystemId: tpSystemId,
      externalId: String(competitionTpId),
    });
    const competition = competitionRef.found
      ? await this.competitions.findById(competitionRef.id)
      : undefined;
    if (competition === undefined) {
      errors.push(
        this.importResults.error({
          item: { match: match.id, competition: competitionTpId },
          message: `Skipping match ${match.id}: its competition (TP id ${competitionTpId}) is not imported.`,
        }),
      );
      return undefined;
    }

    const teamIds = await this.resolveTeams(match, tpSystemId);
    const homeTeamEraId =
      teamIds.home === undefined
        ? undefined
        : await this.teams.findTeamEraId(teamIds.home, competition.eraId);
    const awayTeamEraId =
      teamIds.away === undefined
        ? undefined
        : await this.teams.findTeamEraId(teamIds.away, competition.eraId);
    if (homeTeamEraId === undefined || awayTeamEraId === undefined) {
      const rosters = [
        ...(homeTeamEraId === undefined ? [match.homeTeamTpId] : []),
        ...(awayTeamEraId === undefined ? [match.awayTeamTpId] : []),
      ];
      errors.push(
        this.importResults.error({
          item: { match: match.id, rosters },
          message: `Skipping match ${match.id}: could not resolve the team era of roster(s) ${rosters.join(', ')} in its competition's era.`,
        }),
      );
      return undefined;
    }
    const legacyTpIds = await this.storedLegacyTpIds(
      match,
      teamIds,
      tpSystemId,
    );

    return {
      tpSystemId,
      competitionId: competition.id,
      competitionTpId,
      competitionType: competition.type,
      eraId: competition.eraId,
      homeTeamEraId,
      awayTeamEraId,
      homeTeamLegacyTpIds: legacyTpIds.home,
      awayTeamLegacyTpIds: legacyTpIds.away,
    };
  }

  /**
   * Each side's stored old numeric TP ids, read in one query for the sides
   * TP names by UUID; a side TP names by numeric id gets none, and nothing
   * is read when neither side is named by UUID.
   */
  private async storedLegacyTpIds(
    match: TpMatchTeams,
    teamIds: MatchSides<number | undefined>,
    tpSystemId: number,
  ): Promise<MatchSides<string[]>> {
    const home = this.ids.isLegacyNumeric(match.homeTeamTpId)
      ? undefined
      : teamIds.home;
    const away = this.ids.isLegacyNumeric(match.awayTeamTpId)
      ? undefined
      : teamIds.away;
    const uuidTeamIds = [home, away].filter((id) => id !== undefined);
    if (uuidTeamIds.length === 0) {
      return { home: [], away: [] };
    }
    const stored = await this.teams.findExternalIds(uuidTeamIds, tpSystemId);
    const legacyIds = (teamId: number | undefined): string[] =>
      teamId === undefined
        ? []
        : (stored.get(teamId) ?? []).filter((id) =>
            this.ids.isLegacyNumeric(id),
          );
    return { home: legacyIds(home), away: legacyIds(away) };
  }

  /**
   * Both sides' teams by TP roster id, in one batch; a UUID side not found
   * that has an old numeric id is retried by it, in a second batch. A
   * numeric side is never retried: its own id is already its old id.
   */
  private async resolveTeams(
    match: TpMatchTeams,
    tpSystemId: number,
  ): Promise<MatchSides<number | undefined>> {
    const home: TeamTpIds = {
      id: match.homeTeamTpId,
      legacyId: match.homeTeamLegacyTpId,
    };
    const away: TeamTpIds = {
      id: match.awayTeamTpId,
      legacyId: match.awayTeamLegacyTpId,
    };
    const found = await this.teamIdsByTpId([home.id, away.id], tpSystemId);
    const retryId = ({ id, legacyId }: TeamTpIds): string | undefined =>
      found.has(id) || this.ids.isLegacyNumeric(id) ? undefined : legacyId;
    const foundByLegacyId = await this.teamIdsByTpId(
      [home, away].map(retryId).filter((id) => id !== undefined),
      tpSystemId,
    );
    const teamId = (side: TeamTpIds): number | undefined => {
      const legacyId = retryId(side);
      return legacyId === undefined
        ? found.get(side.id)
        : foundByLegacyId.get(legacyId);
    };
    return { home: teamId(home), away: teamId(away) };
  }

  /** Team id by TP id, in one batch, for the teams that are found. */
  private async teamIdsByTpId(
    tpIds: string[],
    tpSystemId: number,
  ): Promise<Map<string, number>> {
    const teamIds = new Map<string, number>();
    if (tpIds.length === 0) {
      return teamIds;
    }
    const refs = await this.teams.resolveBatch(
      tpIds.map((externalId) => ({ externalSystemId: tpSystemId, externalId })),
    );
    for (const [index, tpId] of tpIds.entries()) {
      const ref = refs.at(index);
      if (ref?.found) {
        teamIds.set(tpId, ref.id);
      }
    }
    return teamIds;
  }
}
