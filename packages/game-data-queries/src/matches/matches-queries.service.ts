import type { Db } from '@blood-bowl-tracker/db';
import {
  and,
  count,
  countDistinct,
  DB,
  eq,
  eras,
  isPlayed,
  isUpcoming,
  matches,
  matchEvents,
  matchTeams,
  teamEras,
} from '@blood-bowl-tracker/db';
import { Inject, Injectable } from '@nestjs/common';

import { countRows } from '../shared/count-all';

/**
 * Read-only match and match-event counts for the Discord bot's stats summary
 * and competition deepdive.
 * Match ingestion is `MatchesService` in packages/game-data.
 */
@Injectable()
export class MatchesQueriesService {
  constructor(@Inject(DB) private readonly db: Db) {}

  async countAll(): Promise<number> {
    const [row] = await this.db
      .select({ count: count() })
      .from(matches)
      .where(isPlayed(matches));
    return row.count;
  }

  countMatchEvents(): Promise<number> {
    return countRows(this.db, matchEvents);
  }

  async countByEra(eraId: number): Promise<number> {
    const [row] = await this.db
      .select({ count: countDistinct(matchTeams.matchId) })
      .from(matchTeams)
      .innerJoin(teamEras, eq(teamEras.id, matchTeams.teamEraId))
      .innerJoin(matches, eq(matches.id, matchTeams.matchId))
      .where(and(isPlayed(matches), eq(teamEras.eraId, eraId)));
    return row.count;
  }

  async countMatchEventsByEra(eraId: number): Promise<number> {
    const [row] = await this.db
      .select({ count: countDistinct(matchEvents.id) })
      .from(matchEvents)
      .innerJoin(matchTeams, eq(matchTeams.matchId, matchEvents.matchId))
      .innerJoin(teamEras, eq(teamEras.id, matchTeams.teamEraId))
      .innerJoin(matches, eq(matches.id, matchEvents.matchId))
      .where(and(isPlayed(matches), eq(teamEras.eraId, eraId)));
    return row.count;
  }

  async countByLeague(leagueId: number): Promise<number> {
    const [row] = await this.db
      .select({ count: countDistinct(matchTeams.matchId) })
      .from(matchTeams)
      .innerJoin(teamEras, eq(teamEras.id, matchTeams.teamEraId))
      .innerJoin(eras, eq(eras.id, teamEras.eraId))
      .innerJoin(matches, eq(matches.id, matchTeams.matchId))
      .where(and(isPlayed(matches), eq(eras.leagueId, leagueId)));
    return row.count;
  }

  async countMatchEventsByLeague(leagueId: number): Promise<number> {
    const [row] = await this.db
      .select({ count: countDistinct(matchEvents.id) })
      .from(matchEvents)
      .innerJoin(matchTeams, eq(matchTeams.matchId, matchEvents.matchId))
      .innerJoin(teamEras, eq(teamEras.id, matchTeams.teamEraId))
      .innerJoin(eras, eq(eras.id, teamEras.eraId))
      .innerJoin(matches, eq(matches.id, matchEvents.matchId))
      .where(and(isPlayed(matches), eq(eras.leagueId, leagueId)));
    return row.count;
  }

  async countByCompetition(competitionId: number): Promise<number> {
    const [row] = await this.db
      .select({ count: count() })
      .from(matches)
      .where(and(isPlayed(matches), eq(matches.competitionId, competitionId)));
    return row.count;
  }

  /**
   * The competition's matches not played yet, split by whether they have a
   * scheduled date. A match whose scheduled date has passed still counts as
   * scheduled until it is played.
   */
  async countUpcomingByCompetition(
    competitionId: number,
  ): Promise<{ scheduled: number; planned: number }> {
    const [row] = await this.db
      .select({ total: count(), scheduled: count(matches.scheduledAt) })
      .from(matches)
      .where(
        and(isUpcoming(matches), eq(matches.competitionId, competitionId)),
      );
    return { scheduled: row.scheduled, planned: row.total - row.scheduled };
  }

  async countMatchEventsByCompetition(competitionId: number): Promise<number> {
    const [row] = await this.db
      .select({ count: countDistinct(matchEvents.id) })
      .from(matchEvents)
      .innerJoin(matches, eq(matches.id, matchEvents.matchId))
      .where(and(isPlayed(matches), eq(matches.competitionId, competitionId)));
    return row.count;
  }
}
