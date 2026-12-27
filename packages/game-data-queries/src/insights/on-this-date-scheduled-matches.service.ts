import type { Db } from '@blood-bowl-tracker/db';
import {
  and,
  asc,
  coaches,
  competitions,
  DB,
  eq,
  eras,
  isUpcoming,
  matches,
  matchTeams,
  races,
  SQL,
  sql,
  teamEras,
  teams,
  UTC_TODAY,
} from '@blood-bowl-tracker/db';
import { MatchScopeFilterService } from '@blood-bowl-tracker/game-data';
import { Inject, Injectable } from '@nestjs/common';

import type { OnThisDateOptions } from './on-this-date.service';

export interface OnThisDateScheduledTeam {
  teamId: number;
  teamName: string;
  raceName: string;
  coachName: string;
}

export interface OnThisDateScheduledMatch {
  matchId: number;
  scheduledAt: Date;
  competitionName: string;
  teams: OnThisDateScheduledTeam[];
}

/**
 * The matches scheduled for a calendar date but not yet played: the upcoming
 * counterpart of `OnThisDateService`, which reads played matches only.
 */
@Injectable()
export class OnThisDateScheduledMatchesService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly matchScopeFilter: MatchScopeFilterService,
  ) {}

  /**
   * Month and day are compared in UTC, as `OnThisDateService` does for played
   * matches. A match stays listed for the whole of its UTC day, also after its
   * start time; an unplayed match from an earlier day is stale or cancelled
   * and is left out. A match without a scheduled time never satisfies these
   * comparisons, so it needs no condition of its own.
   */
  private dateFilter(options: OnThisDateOptions): SQL | undefined {
    return and(
      sql`extract(month from ${matches.scheduledAt} at time zone 'UTC') = ${sql.param(options.month)}`,
      sql`extract(day from ${matches.scheduledAt} at time zone 'UTC') = ${sql.param(options.day)}`,
      sql`(${matches.scheduledAt} at time zone 'UTC')::date >= ${UTC_TODAY}`,
    );
  }

  /** Earliest match first, ties by match id. */
  async listScheduledMatches(
    options: OnThisDateOptions,
  ): Promise<OnThisDateScheduledMatch[]> {
    const rows = await this.db
      .select({
        matchId: matches.id,
        // Typed non-null: `dateFilter` rejects a missing scheduled time.
        scheduledAt: sql<Date>`${matches.scheduledAt}`.mapWith(
          matches.scheduledAt,
        ),
        competitionName: competitions.name,
        teamId: teams.id,
        teamName: teams.name,
        raceName: races.name,
        coachName: coaches.name,
      })
      .from(matches)
      .innerJoin(competitions, eq(competitions.id, matches.competitionId))
      .innerJoin(matchTeams, eq(matchTeams.matchId, matches.id))
      .innerJoin(teamEras, eq(teamEras.id, matchTeams.teamEraId))
      .innerJoin(eras, eq(eras.id, teamEras.eraId))
      .innerJoin(teams, eq(teams.id, teamEras.teamId))
      .innerJoin(races, eq(races.id, teams.raceId))
      .innerJoin(coaches, eq(coaches.id, teams.coachId))
      .where(
        and(
          isUpcoming(matches),
          this.matchScopeFilter.build(options.scope),
          this.dateFilter(options),
        ),
      )
      .orderBy(asc(matches.scheduledAt), asc(matches.id), asc(matchTeams.id));

    const byMatch = new Map<number, OnThisDateScheduledMatch>();
    for (const { teamId, teamName, raceName, coachName, ...match } of rows) {
      const entry = byMatch.get(match.matchId) ?? { ...match, teams: [] };
      entry.teams.push({ teamId, teamName, raceName, coachName });
      byMatch.set(match.matchId, entry);
    }
    return byMatch.values().toArray();
  }
}
