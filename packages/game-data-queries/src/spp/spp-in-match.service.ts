import type { Db, PgSelect } from '@blood-bowl-tracker/db';
import {
  alias,
  and,
  competitions,
  DB,
  desc,
  eq,
  eras,
  matches,
  matchEvents,
  matchTeams,
  ne,
  players,
  positions,
  sql,
  teamEras,
  teams,
} from '@blood-bowl-tracker/db';
import type { MatchCategory } from '@blood-bowl-tracker/domain-enums';
import type { FactScope } from '@blood-bowl-tracker/game-data';
import { MatchScopeFilterService } from '@blood-bowl-tracker/game-data';
import { Inject, Injectable } from '@nestjs/common';

/**
 * The SPP one team's players gained together in one match, with what a reader
 * needs to place that match: both teams, the date, the category, the
 * competition (id and name) and the competition's era. `count` carries the
 * SPP so the row already fits the leaderboard's ranking shape.
 */
export interface TeamSppInMatchRow {
  teamId: number;
  teamName: string;
  opponentTeamId: number;
  opponentTeamName: string;
  count: number;
  date: string;
  category: MatchCategory;
  competitionId: number;
  competitionName: string;
  eraName: string;
}

/**
 * The SPP one player gained in one match: the same match columns as
 * `TeamSppInMatchRow` (with `teamId`/`teamName` the player's team), plus the
 * player who gained it.
 */
export interface PlayerSppInMatchRow extends TeamSppInMatchRow {
  playerId: number;
  name: string;
}

/*
 * The opposing side of the match. The unaliased match_teams/team_eras/teams
 * are the acting player's own side, which is the side MatchScopeFilterService
 * filters on.
 */
const opponentMatchTeams = alias(matchTeams, 'opponent_match_teams');
const opponentTeamEras = alias(teamEras, 'opponent_team_eras');
const opponentTeams = alias(teams, 'opponent_teams');

/*
 * The era of the match's competition, which is the era the row displays. The
 * unaliased eras table is the acting team's era, used only for scoping.
 */
const competitionEras = alias(eras, 'competition_eras');

/**
 * Star Player Points gained within a single match: the per-event
 * `match_events.spp_value` awards summed per match rather than over a whole
 * career (compare `SppTotalsService` in `game-data`). Only events where the
 * player is the ACTING participant count, and there is no action-type
 * restriction: SPP-earning events are not one fixed type set.
 *
 * Both rankings (per player, per team) share the same rules:
 *
 * - Groups whose sum is 0 are dropped (`HAVING ... <> 0`, the same rule as
 *   `SppTotalsService.topPlayersBySppSum`). Star players are excluded, as in
 *   every other cross-player ranking: they dominate SPP by nature.
 * - The opposing side is the match's other `match_teams` row. A match always
 *   has exactly two sides, so each group yields one row; a match recorded
 *   with only one side has no opponent and is left out.
 * - Scoping by league, era, competition or match category goes through the
 *   acting side's team era, while the row's `eraName` is the competition's
 *   era.
 * - Grouped by primary keys only; Postgres treats every other selected column
 *   of those tables as functionally dependent on its key. Ordered by SPP
 *   alone: equal totals come back in whatever order the database produces,
 *   and the caller groups them into one rank. `limit` is the caller's fetch
 *   window (see the bot's `TOPLIST_FETCH_LIMIT`), large enough to see a full
 *   tie group at the cutoff.
 */
@Injectable()
export class SppInMatchService {
  private readonly total = sql<number>`coalesce(sum(${matchEvents.sppValue}), 0)::int`;

  /** The match-level columns every row carries, whoever gained the SPP. */
  private readonly matchColumns = {
    teamId: teams.id,
    teamName: teams.name,
    opponentTeamId: opponentTeams.id,
    opponentTeamName: opponentTeams.name,
    count: this.total,
    date: sql<string>`(${matches.playedAt} at time zone 'UTC')::date`,
    category: matches.category,
    competitionId: competitions.id,
    competitionName: competitions.name,
    eraName: competitionEras.name,
  };

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly matchScopeFilter: MatchScopeFilterService,
  ) {}

  /**
   * Player-match pairs ranked by the SPP the player gained in that match,
   * most first; a player appears once per match.
   */
  topPlayersBySppInMatch(
    scope: FactScope,
    limit: number,
  ): Promise<PlayerSppInMatchRow[]> {
    return this.withMatchSides(
      this.db
        .select({
          playerId: players.id,
          name: players.name,
          ...this.matchColumns,
        })
        .from(matchEvents)
        .$dynamic(),
    )
      .where(this.nonStarEventsInScope(scope))
      .groupBy(
        players.id,
        matches.id,
        teams.id,
        opponentTeams.id,
        competitions.id,
        competitionEras.id,
      )
      .having(ne(this.total, 0))
      .orderBy(desc(this.total))
      .limit(limit);
  }

  /**
   * Team-match pairs ranked by the SPP all of the team's non-star players
   * gained together in that match, most first; a team appears once per
   * match.
   */
  topTeamsBySppInMatch(
    scope: FactScope,
    limit: number,
  ): Promise<TeamSppInMatchRow[]> {
    return this.withMatchSides(
      this.db.select(this.matchColumns).from(matchEvents).$dynamic(),
    )
      .where(this.nonStarEventsInScope(scope))
      .groupBy(
        teams.id,
        matches.id,
        opponentTeams.id,
        competitions.id,
        competitionEras.id,
      )
      .having(ne(this.total, 0))
      .orderBy(desc(this.total))
      .limit(limit);
  }

  /**
   * Joins each acting event to its player and position, the acting side
   * with its match, competition, competition era, team era, era and team,
   * then the opposing side with its team.
   */
  private withMatchSides<T extends PgSelect>(query: T) {
    return query
      .innerJoin(players, eq(players.id, matchEvents.actingPlayerId))
      .innerJoin(positions, eq(positions.id, players.positionId))
      .innerJoin(matchTeams, eq(matchTeams.id, matchEvents.actingMatchTeamId))
      .innerJoin(matches, eq(matches.id, matchTeams.matchId))
      .innerJoin(competitions, eq(competitions.id, matches.competitionId))
      .innerJoin(competitionEras, eq(competitionEras.id, competitions.eraId))
      .innerJoin(teamEras, eq(teamEras.id, matchTeams.teamEraId))
      .innerJoin(eras, eq(eras.id, teamEras.eraId))
      .innerJoin(teams, eq(teams.id, teamEras.teamId))
      .innerJoin(
        opponentMatchTeams,
        and(
          eq(opponentMatchTeams.matchId, matchTeams.matchId),
          ne(opponentMatchTeams.id, matchTeams.id),
        ),
      )
      .innerJoin(
        opponentTeamEras,
        eq(opponentTeamEras.id, opponentMatchTeams.teamEraId),
      )
      .innerJoin(opponentTeams, eq(opponentTeams.id, opponentTeamEras.teamId));
  }

  /** The scope filter on the acting side, plus the star-player exclusion. */
  private nonStarEventsInScope(scope: FactScope) {
    return and(
      this.matchScopeFilter.build(scope),
      eq(positions.isStarPlayer, false),
    );
  }
}
