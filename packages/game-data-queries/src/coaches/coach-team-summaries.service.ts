import type { Db } from '@blood-bowl-tracker/db';
import {
  and,
  countDistinct,
  DB,
  eq,
  inArray,
  isPlayed,
  matches,
  matchTeams,
  sql,
  teamEras,
  teams,
} from '@blood-bowl-tracker/db';
import { Inject, Injectable } from '@nestjs/common';

/** A coach's teams in short: the latest one, how many, and when they played. */
export interface CoachTeamSummary {
  latestTeamName: string;
  teamCount: number;
  /** UTC days (YYYY-MM-DD) of the first and last played match over all teams. */
  played: { start: string; end: string } | undefined;
}

@Injectable()
export class CoachTeamSummariesService {
  constructor(@Inject(DB) private readonly db: Db) {}

  /**
   * Team summaries for a batch of coaches, keyed by coach id. The latest team
   * is the first that `CoachesQueriesService.getRecentTeams` lists: most recent
   * UTC day of play, then highest team id. The left joins keep teams without a
   * played match, which sort last, so a coach who has not played still has an
   * entry. A coach without a team has none. An empty id list short-circuits
   * rather than issuing an empty `inArray`, which SQL would reject.
   */
  async getTeamSummariesByIds(
    coachIds: number[],
  ): Promise<Map<number, CoachTeamSummary>> {
    if (coachIds.length === 0) {
      return new Map();
    }
    const rows = await this.db
      .select({
        coachId: teams.coachId,
        latestTeamName: sql<string>`(array_agg(${teams.name} order by (${matches.playedAt} at time zone 'UTC')::date desc nulls last, ${teams.id} desc))[1]`,
        teamCount: countDistinct(teams.id),
        start: sql<
          string | null
        >`(min(${matches.playedAt}) at time zone 'UTC')::date`,
        end: sql<
          string | null
        >`(max(${matches.playedAt}) at time zone 'UTC')::date`,
      })
      .from(teams)
      .leftJoin(teamEras, eq(teamEras.teamId, teams.id))
      .leftJoin(matchTeams, eq(matchTeams.teamEraId, teamEras.id))
      .leftJoin(
        matches,
        and(eq(matches.id, matchTeams.matchId), isPlayed(matches)),
      )
      .where(inArray(teams.coachId, coachIds))
      .groupBy(teams.coachId);
    return new Map(
      rows.map(({ coachId, latestTeamName, teamCount, start, end }) => [
        coachId,
        {
          latestTeamName,
          teamCount,
          played: start === null || end === null ? undefined : { start, end },
        },
      ]),
    );
  }
}
