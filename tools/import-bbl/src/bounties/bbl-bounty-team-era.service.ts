import type {
  Era,
  TeamEra,
  UpsertTeam,
} from '@blood-bowl-tracker/api-contract';
import type { ImportError } from '@blood-bowl-tracker/import';
import { TeamsImportService } from '@blood-bowl-tracker/import';
import { Injectable } from '@nestjs/common';

/** The run-wide state team-era lookups share. */
export interface BblTeamEraContext {
  teamsByCode: Map<string, UpsertTeam>;
  /** The curated eras by id, for their start dates. */
  eraById: ReadonlyMap<number, Pick<Era, 'startDate'>>;
  /** Every team era of each team code read so far; undefined when it could not be read. */
  cache: Map<string, TeamEra[] | undefined>;
}

export interface BblTeamEraRequest {
  teamCode: string;
  eraId: number;
  context: BblTeamEraContext;
}

/**
 * Finds a BBL team's team era for a given era without ever creating one. A
 * team upsert with an empty era list adds no team era (team eras are only
 * ever inserted for the eras an upsert lists) and answers with every team
 * era the team already has, so the team's payload from the teams step is
 * re-sent with no eras and the answer searched. Each team is read once per
 * run.
 *
 * The team era in the requested era wins. Without one, the team's only team
 * era is used; among several, the one whose era starts nearest the requested
 * era's start, the earlier era on a tie. Undefined when the team has no team
 * era, or several and a start date needed to compare them is unknown.
 */
@Injectable()
export class BblBountyTeamEraService {
  constructor(private readonly teamsImport: TeamsImportService) {}

  async resolve(
    request: BblTeamEraRequest,
    errors: ImportError[],
  ): Promise<number | undefined> {
    const teamEras = await this.teamErasOf(request, errors);
    if (teamEras === undefined) {
      return undefined;
    }
    const exact = teamEras.find((teamEra) => teamEra.eraId === request.eraId);
    if (exact !== undefined) {
      return exact.id;
    }
    const firstTeamEra = teamEras.at(0);
    if (firstTeamEra !== undefined && teamEras.length === 1) {
      return firstTeamEra.id;
    }
    return this.nearest(teamEras, request);
  }

  /** The team era whose era starts nearest the requested era, if decidable. */
  private nearest(
    teamEras: TeamEra[],
    { eraId, context }: BblTeamEraRequest,
  ): number | undefined {
    const target = this.startOf(eraId, context);
    if (target === undefined) {
      return undefined;
    }
    let best: { id: number; start: number; distance: number } | undefined;
    for (const teamEra of teamEras) {
      const start = this.startOf(teamEra.eraId, context);
      if (start === undefined) {
        return undefined;
      }
      const distance = Math.abs(start - target);
      if (
        best === undefined ||
        distance < best.distance ||
        (distance === best.distance && start < best.start)
      ) {
        best = { id: teamEra.id, start, distance };
      }
    }
    return best?.id;
  }

  /** An era's start as a timestamp; undefined when unknown or unparsable. */
  private startOf(
    eraId: number,
    context: BblTeamEraContext,
  ): number | undefined {
    const startDate = context.eraById.get(eraId)?.startDate;
    const start = startDate === undefined ? NaN : Date.parse(startDate);
    return Number.isNaN(start) ? undefined : start;
  }

  private async teamErasOf(
    { teamCode, context }: BblTeamEraRequest,
    errors: ImportError[],
  ): Promise<TeamEra[] | undefined> {
    if (context.cache.has(teamCode)) {
      return context.cache.get(teamCode);
    }
    const team = context.teamsByCode.get(teamCode);
    const eras =
      team === undefined
        ? undefined
        : (await this.teamsImport.upsert({ ...team, eras: [] }, errors))?.eras;
    context.cache.set(teamCode, eras);
    return eras;
  }
}
