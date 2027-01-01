import type { Db } from '@blood-bowl-tracker/db';
import {
  and,
  competitions,
  count,
  countDistinct,
  DB,
  eq,
  eras,
  externalSystems,
  isPlayed,
  isUpcoming,
  matches,
  matchEvents,
  matchExternalIds,
  matchTeams,
  or,
  teamEras,
} from '@blood-bowl-tracker/db';
import type { FactScope } from '@blood-bowl-tracker/game-data';
import { Inject, Injectable } from '@nestjs/common';

import { aggregateRow } from '../shared/aggregate-row';
import { countRows } from '../shared/count-all';

/** Matches split by how far they have come. No match is in two of these. */
export interface MatchStatusCounts {
  /** Not played, and without a scheduled time. */
  planned: number;
  /** Not played, but with a scheduled time, which may have passed. */
  scheduled: number;
  played: number;
}

/**
 * Read-only match and match-event counts for the Discord bot's stats summary
 * and competition deepdive, and a match's ids in external systems.
 * Match ingestion is `MatchesService` in packages/game-data.
 */
@Injectable()
export class MatchesQueriesService {
  constructor(@Inject(DB) private readonly db: Db) {}

  /**
   * Every match in the scope, split by status. A match its source removed
   * before it was played is left out. The era and league are read from the
   * match's competition rather than its teams (which is what
   * `MatchScopeFilterService` narrows an era on), so a match with no teams
   * linked yet is counted too.
   */
  async countByStatus(
    scope: Pick<FactScope, 'leagueId' | 'eraId' | 'competitionId'>,
  ): Promise<MatchStatusCounts> {
    const rows = await this.db
      .select({
        total: count(),
        scheduled: count(matches.scheduledAt),
        played: count(matches.playedAt),
      })
      .from(matches)
      .innerJoin(competitions, eq(competitions.id, matches.competitionId))
      .innerJoin(eras, eq(eras.id, competitions.eraId))
      .where(
        and(
          or(isPlayed(matches), isUpcoming(matches)),
          scope.leagueId === undefined
            ? undefined
            : eq(eras.leagueId, scope.leagueId),
          scope.eraId === undefined
            ? undefined
            : eq(competitions.eraId, scope.eraId),
          scope.competitionId === undefined
            ? undefined
            : eq(matches.competitionId, scope.competitionId),
        ),
      );
    const { total, scheduled, played } = aggregateRow(rows);
    return { planned: total - scheduled - played, scheduled, played };
  }

  async countAll(): Promise<number> {
    const rows = await this.db
      .select({ count: count() })
      .from(matches)
      .where(isPlayed(matches));
    return aggregateRow(rows).count;
  }

  countMatchEvents(): Promise<number> {
    return countRows(this.db, matchEvents);
  }

  async countByEra(eraId: number): Promise<number> {
    const rows = await this.db
      .select({ count: countDistinct(matchTeams.matchId) })
      .from(matchTeams)
      .innerJoin(teamEras, eq(teamEras.id, matchTeams.teamEraId))
      .innerJoin(matches, eq(matches.id, matchTeams.matchId))
      .where(and(isPlayed(matches), eq(teamEras.eraId, eraId)));
    return aggregateRow(rows).count;
  }

  async countMatchEventsByEra(eraId: number): Promise<number> {
    const rows = await this.db
      .select({ count: countDistinct(matchEvents.id) })
      .from(matchEvents)
      .innerJoin(matchTeams, eq(matchTeams.matchId, matchEvents.matchId))
      .innerJoin(teamEras, eq(teamEras.id, matchTeams.teamEraId))
      .innerJoin(matches, eq(matches.id, matchEvents.matchId))
      .where(and(isPlayed(matches), eq(teamEras.eraId, eraId)));
    return aggregateRow(rows).count;
  }

  async countByLeague(leagueId: number): Promise<number> {
    const rows = await this.db
      .select({ count: countDistinct(matchTeams.matchId) })
      .from(matchTeams)
      .innerJoin(teamEras, eq(teamEras.id, matchTeams.teamEraId))
      .innerJoin(eras, eq(eras.id, teamEras.eraId))
      .innerJoin(matches, eq(matches.id, matchTeams.matchId))
      .where(and(isPlayed(matches), eq(eras.leagueId, leagueId)));
    return aggregateRow(rows).count;
  }

  async countMatchEventsByLeague(leagueId: number): Promise<number> {
    const rows = await this.db
      .select({ count: countDistinct(matchEvents.id) })
      .from(matchEvents)
      .innerJoin(matchTeams, eq(matchTeams.matchId, matchEvents.matchId))
      .innerJoin(teamEras, eq(teamEras.id, matchTeams.teamEraId))
      .innerJoin(eras, eq(eras.id, teamEras.eraId))
      .innerJoin(matches, eq(matches.id, matchEvents.matchId))
      .where(and(isPlayed(matches), eq(eras.leagueId, leagueId)));
    return aggregateRow(rows).count;
  }

  async countByCompetition(competitionId: number): Promise<number> {
    const rows = await this.db
      .select({ count: count() })
      .from(matches)
      .where(and(isPlayed(matches), eq(matches.competitionId, competitionId)));
    return aggregateRow(rows).count;
  }

  /**
   * The competition's matches not played yet, split by whether they have a
   * scheduled date. A match whose scheduled date has passed still counts as
   * scheduled until it is played.
   */
  async countUpcomingByCompetition(
    competitionId: number,
  ): Promise<{ scheduled: number; planned: number }> {
    const rows = await this.db
      .select({ total: count(), scheduled: count(matches.scheduledAt) })
      .from(matches)
      .where(
        and(isUpcoming(matches), eq(matches.competitionId, competitionId)),
      );
    const { total, scheduled } = aggregateRow(rows);
    return { scheduled, planned: total - scheduled };
  }

  async countMatchEventsByCompetition(competitionId: number): Promise<number> {
    const rows = await this.db
      .select({ count: countDistinct(matchEvents.id) })
      .from(matchEvents)
      .innerJoin(matches, eq(matches.id, matchEvents.matchId))
      .where(and(isPlayed(matches), eq(matches.competitionId, competitionId)));
    return aggregateRow(rows).count;
  }

  /**
   * Every external id of the match in the system named `externalSystemName`,
   * sorted; none when that system does not exist. A TP match has a numeric
   * id, a UUID or both here.
   */
  async listExternalIds(
    matchId: number,
    externalSystemName: string,
  ): Promise<string[]> {
    const rows = await this.db
      .select({ externalId: matchExternalIds.externalId })
      .from(matchExternalIds)
      .innerJoin(
        externalSystems,
        eq(externalSystems.id, matchExternalIds.externalSystemId),
      )
      .where(
        and(
          eq(matchExternalIds.matchId, matchId),
          eq(externalSystems.name, externalSystemName),
        ),
      )
      .orderBy(matchExternalIds.externalId);
    return rows.map((row) => row.externalId);
  }
}
