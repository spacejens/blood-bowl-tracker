import type { Db } from '@blood-bowl-tracker/db';
import {
  and,
  coaches,
  competitionTeams,
  countDistinct,
  DB,
  eq,
  eras,
  externalSystems,
  ilike,
  inArray,
  isPlayed,
  matches,
  matchTeams,
  races,
  sql,
  teamEraExternalIds,
  teamEras,
  teams,
} from '@blood-bowl-tracker/db';
import type { FactScope } from '@blood-bowl-tracker/game-data';
import { Inject, Injectable } from '@nestjs/common';

import { aggregateRow } from '../shared/aggregate-row';
import { countRows } from '../shared/count-all';
import { LikePatternService } from '../shared/like-pattern.service';
import type { TeamSppInMatchRow } from '../spp/spp-in-match.service';
import { SppInMatchService } from '../spp/spp-in-match.service';

/** One external id of a team era, as `listTeamEraExternalIds` returns it. */
export interface TeamEraExternalIdRow {
  teamEraId: number;
  externalId: string;
}

/**
 * Read-only team lookups and scoped counts for the Discord bot. Team
 * ingestion is `TeamsService` in packages/game-data; team toplists are
 * `TeamsStatisticsService` and `TeamAverageStatisticsService`, plus the
 * single-match SPP ranking delegated to `SppInMatchService`.
 */
@Injectable()
export class TeamsQueriesService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly likePattern: LikePatternService,
    private readonly sppInMatch: SppInMatchService,
  ) {}

  searchByNamePrefix(
    prefix: string,
    limit: number,
  ): Promise<{ id: number; name: string }[]> {
    return this.db
      .select({ id: teams.id, name: teams.name })
      .from(teams)
      .where(ilike(teams.name, `${this.likePattern.escape(prefix)}%`))
      .limit(limit);
  }

  async findById(id: number): Promise<
    | {
        id: number;
        name: string;
        raceName: string;
        raceId: number;
        coachName: string;
        coachId: number;
      }
    | undefined
  > {
    const rows = await this.db
      .select({
        id: teams.id,
        name: teams.name,
        raceName: races.name,
        raceId: races.id,
        coachName: coaches.name,
        coachId: coaches.id,
      })
      .from(teams)
      .innerJoin(races, eq(races.id, teams.raceId))
      .innerJoin(coaches, eq(coaches.id, teams.coachId))
      .where(eq(teams.id, id));
    return rows[0];
  }

  async listEras(
    teamId: number,
  ): Promise<{ id: number; name: string; teamEraId: number }[]> {
    return this.db
      .select({ id: eras.id, name: eras.name, teamEraId: teamEras.id })
      .from(teamEras)
      .innerJoin(eras, eq(eras.id, teamEras.eraId))
      .where(eq(teamEras.teamId, teamId))
      .orderBy(eras.startDate, eras.name);
  }

  /**
   * Every external id of `teamEraIds` in the system named
   * `externalSystemName`, by team era then id; none when that system does
   * not exist. How the Discord bot finds a team era's TP roster ids.
   */
  async listTeamEraExternalIds(
    teamEraIds: readonly number[],
    externalSystemName: string,
  ): Promise<TeamEraExternalIdRow[]> {
    if (teamEraIds.length === 0) {
      return [];
    }
    return this.db
      .select({
        teamEraId: teamEraExternalIds.teamEraId,
        externalId: teamEraExternalIds.externalId,
      })
      .from(teamEraExternalIds)
      .innerJoin(
        externalSystems,
        eq(externalSystems.id, teamEraExternalIds.externalSystemId),
      )
      .where(
        and(
          inArray(teamEraExternalIds.teamEraId, [...teamEraIds]),
          eq(externalSystems.name, externalSystemName),
        ),
      )
      .orderBy(teamEraExternalIds.teamEraId, teamEraExternalIds.externalId);
  }

  async getCareerSpan(
    teamId: number,
  ): Promise<{ start: string; end: string } | undefined> {
    // Aggregate over zero rows still returns one row with null start/end, so a
    // null start marks a team that has recorded no matches. Each aggregate is
    // converted to a UTC calendar day (YYYY-MM-DD) after aggregating, so the
    // span does not depend on the database session's timezone and the resolver
    // can render the strings directly.
    const row = (
      await this.db
        .select({
          start: sql<
            string | null
          >`(min(${matches.playedAt}) at time zone 'UTC')::date`,
          end: sql<
            string | null
          >`(max(${matches.playedAt}) at time zone 'UTC')::date`,
        })
        .from(matches)
        .innerJoin(matchTeams, eq(matchTeams.matchId, matches.id))
        .innerJoin(teamEras, eq(teamEras.id, matchTeams.teamEraId))
        .innerJoin(teams, eq(teams.id, teamEras.teamId))
        .where(and(isPlayed(matches), eq(teams.id, teamId)))
    ).at(0);
    if (row === undefined || row.start === null || row.end === null) {
      return undefined;
    }
    return { start: row.start, end: row.end };
  }

  /**
   * Team-match pairs ranked by the SPP the team's non-star players gained
   * together in that single match, most first — see
   * SppInMatchService.topTeamsBySppInMatch. A team appears once per match,
   * so possibly several times.
   */
  topTeamsBySppInMatch(
    scope: FactScope,
    limit: number,
  ): Promise<TeamSppInMatchRow[]> {
    return this.sppInMatch.topTeamsBySppInMatch(scope, limit);
  }

  countAll(): Promise<number> {
    return countRows(this.db, teams);
  }

  async countByEra(eraId: number): Promise<number> {
    const rows = await this.db
      .select({
        count: countDistinct(teamEras.teamId),
      })
      .from(teamEras)
      .where(eq(teamEras.eraId, eraId));
    return aggregateRow(rows).count;
  }

  async countByLeague(leagueId: number): Promise<number> {
    const rows = await this.db
      .select({
        count: countDistinct(teamEras.teamId),
      })
      .from(teamEras)
      .innerJoin(eras, eq(eras.id, teamEras.eraId))
      .where(eq(eras.leagueId, leagueId));
    return aggregateRow(rows).count;
  }

  async countByCompetition(competitionId: number): Promise<number> {
    const rows = await this.db
      .select({
        count: countDistinct(teamEras.teamId),
      })
      .from(competitionTeams)
      .innerJoin(teamEras, eq(teamEras.id, competitionTeams.teamEraId))
      .where(eq(competitionTeams.competitionId, competitionId));
    return aggregateRow(rows).count;
  }
}
