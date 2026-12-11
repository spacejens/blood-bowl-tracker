import type { TeamEra, UpsertTeam } from '@blood-bowl-tracker/api-contract';
import type { ImportError } from '@blood-bowl-tracker/import';
import { TeamsImportService } from '@blood-bowl-tracker/import';
import { Injectable } from '@nestjs/common';

/** The run-wide state team-era lookups share. */
export interface BblTeamEraContext {
  teamsByCode: Map<string, UpsertTeam>;
  /** Every team era of each team code read so far; undefined when it could not be read. */
  cache: Map<string, TeamEra[] | undefined>;
}

export interface BblTeamEraRequest {
  teamCode: string;
  eraId: number;
  context: BblTeamEraContext;
}

/**
 * Finds a BBL team's team era in a given era without ever creating one. A
 * team upsert with an empty era list adds no team era (team eras are only
 * ever inserted for the eras an upsert lists) and answers with every team
 * era the team already has, so the team's payload from the teams step is
 * re-sent with no eras and the answer searched. Each team is read once per
 * run.
 */
@Injectable()
export class BblBountyTeamEraService {
  constructor(private readonly teamsImport: TeamsImportService) {}

  async resolve(
    request: BblTeamEraRequest,
    errors: ImportError[],
  ): Promise<number | undefined> {
    const eras = await this.teamErasOf(request, errors);
    return eras?.find((teamEra) => teamEra.eraId === request.eraId)?.id;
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
