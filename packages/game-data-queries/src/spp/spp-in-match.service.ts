import type { Db, PgSelect } from '@blood-bowl-tracker/db';
import {
  alias,
  and,
  competitions,
  count,
  DB,
  desc,
  eq,
  eras,
  isPlayed,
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

/** One opposing side of a match. */
export interface SppInMatchOpponent {
  teamId: number;
  teamName: string;
}

/**
 * The SPP one team's players gained together in one match, with what a reader
 * needs to place that match: the team, every opposing side (`opponents`,
 * never empty, ordered by team id; one entry in an ordinary match, several in
 * a merged final), the date, the category, the competition (id and name) and
 * the competition's era. `count` carries the SPP so the row already fits the
 * leaderboard's ranking shape.
 */
export interface TeamSppInMatchRow {
  teamId: number;
  teamName: string;
  opponents: SppInMatchOpponent[];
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

/** One player and the number of matches in which they gained SPP. */
export interface PlayerMatchesWithSppRow {
  playerId: number;
  name: string;
  count: number;
}

/*
 * The opposing sides of the match. The unaliased match_teams/team_eras/teams
 * are the acting player's own side, which is the side MatchScopeFilterService
 * filters on.
 */
const opponentMatchTeams = alias(matchTeams, 'opponent_match_teams');
const opponentTeamEras = alias(teamEras, 'opponent_team_eras');
const opponentTeams = alias(teams, 'opponent_teams');

/*
 * Every other side of the acting team's match, correlated on the grouped
 * match and team columns. Used in subqueries rather than joined, so the
 * acting events (and so the SPP sum) are never repeated once per opponent.
 */
const opposingSides = sql`from ${matchTeams} opponent_match_teams
  inner join ${teamEras} opponent_team_eras
    on ${opponentTeamEras.id} = ${opponentMatchTeams.teamEraId}
  inner join ${teams} opponent_teams
    on ${opponentTeams.id} = ${opponentTeamEras.teamId}
  where ${opponentMatchTeams.matchId} = ${matches.id}
    and ${opponentTeams.id} <> ${teams.id}`;

/*
 * The era of the match's competition, which is the era the row displays. The
 * unaliased eras table is the acting team's era, used only for scoping.
 */
const competitionEras = alias(eras, 'competition_eras');

/** Per-group SPP: the sum of the acting events' `spp_value`. */
const total = sql<number>`coalesce(sum(${matchEvents.sppValue}), 0)::int`;

/** The match-level columns every row carries, whoever gained the SPP. */
const matchColumns = {
  teamId: teams.id,
  teamName: teams.name,
  opponents: sql<
    SppInMatchOpponent[]
  >`(select json_agg(json_build_object('teamId', ${opponentTeams.id}, 'teamName', ${opponentTeams.name}) order by ${opponentTeams.id}) ${opposingSides})`,
  count: total,
  date: sql<string>`(${matches.playedAt} at time zone 'UTC')::date`,
  category: matches.category,
  competitionId: competitions.id,
  competitionName: competitions.name,
  eraName: competitionEras.name,
};

/**
 * Star Player Points gained within a single match: the per-event
 * `match_events.spp_value` awards summed per match rather than over a whole
 * career (compare `SppTotalsService` in `game-data`). Only events where the
 * player is the ACTING participant count, and there is no action-type
 * restriction: SPP-earning events are not one fixed type set.
 *
 * The per-match rankings (per player, per team) and the per-player count of
 * matches with SPP share the same rules:
 *
 * - Groups whose sum is 0 are dropped (`HAVING ... <> 0`, the same rule as
 *   `SppToplistService.topPlayersBySppSum`). Star players are excluded, as in
 *   every other cross-player ranking: they dominate SPP by nature.
 * - A match has two or more sides (a merged final has four), so a row names
 *   every other side as an opponent, ordered by team id, and is still one row
 *   per team (or player) and match with the SPP counted once. The opponents
 *   come from a correlated subquery, not a join, because joining them into
 *   the aggregation would repeat each event once per opponent and multiply
 *   the sum. A match recorded with only one side has no opponent and is left
 *   out.
 * - Scoping by league, era, competition or match category goes through the
 *   acting side's team era, while the row's `eraName` is the competition's
 *   era.
 * - Grouped by primary keys only; Postgres treats every other selected column
 *   of those tables as functionally dependent on its key. Ordered by SPP
 *   alone: equal totals come back in whatever order the database produces,
 *   and the caller groups them into one rank. `limit` is the caller's fetch
 *   window (see the bot's `TOPLIST_FETCH_LIMIT`), large enough to see a full
 *   tie group at the cutoff.
 * - The match count ranks players by how many player-match pairs of the
 *   per-player ranking they have: each match counts once, however many SPP
 *   events it holds. It is ordered by that count alone, with the same tie
 *   handling as above.
 */
@Injectable()
export class SppInMatchService {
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
    return this.joinMatchSides(
      this.db
        .select({
          playerId: players.id,
          name: players.name,
          ...matchColumns,
        })
        .from(matchEvents)
        .$dynamic(),
    )
      .where(this.nonStarEventsInScope(scope))
      .groupBy(
        players.id,
        matches.id,
        teams.id,
        competitions.id,
        competitionEras.id,
      )
      .having(ne(total, 0))
      .orderBy(desc(total))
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
    return this.joinMatchSides(
      this.db.select(matchColumns).from(matchEvents).$dynamic(),
    )
      .where(this.nonStarEventsInScope(scope))
      .groupBy(teams.id, matches.id, competitions.id, competitionEras.id)
      .having(ne(total, 0))
      .orderBy(desc(total))
      .limit(limit);
  }

  /**
   * Players ranked by the number of matches in which they gained SPP, most
   * first: exactly the player-match pairs `topPlayersBySppInMatch` ranks,
   * counted per player.
   */
  topPlayersByMatchesWithSpp(
    scope: FactScope,
    limit: number,
  ): Promise<PlayerMatchesWithSppRow[]> {
    const playerMatches = this.sppGainingPlayerMatches(scope);
    const matchCount = count();
    return this.db
      .select({
        playerId: playerMatches.playerId,
        name: playerMatches.name,
        count: matchCount,
      })
      .from(playerMatches)
      .groupBy(playerMatches.playerId, playerMatches.name)
      .orderBy(desc(matchCount))
      .limit(limit);
  }

  /**
   * One row per player and match with a non-zero SPP sum, as a subquery. The
   * player's name is selected here, where it depends on the grouped player
   * id, so the outer count needs no join back to `players`.
   */
  private sppGainingPlayerMatches(scope: FactScope) {
    return this.joinMatchSides(
      this.db
        .select({ playerId: players.id, name: players.name })
        .from(matchEvents)
        .$dynamic(),
    )
      .where(this.nonStarEventsInScope(scope))
      .groupBy(players.id, matches.id)
      .having(ne(total, 0))
      .as('spp_gaining_player_matches');
  }

  /**
   * Joins each acting event to its player and position, the acting side
   * with its match, competition, competition era, team era, era and team.
   */
  private joinMatchSides<T extends PgSelect>(query: T) {
    return query
      .innerJoin(players, eq(players.id, matchEvents.actingPlayerId))
      .innerJoin(positions, eq(positions.id, players.positionId))
      .innerJoin(matchTeams, eq(matchTeams.id, matchEvents.actingMatchTeamId))
      .innerJoin(
        matches,
        and(eq(matches.id, matchTeams.matchId), isPlayed(matches)),
      )
      .innerJoin(competitions, eq(competitions.id, matches.competitionId))
      .innerJoin(competitionEras, eq(competitionEras.id, competitions.eraId))
      .innerJoin(teamEras, eq(teamEras.id, matchTeams.teamEraId))
      .innerJoin(eras, eq(eras.id, teamEras.eraId))
      .innerJoin(teams, eq(teams.id, teamEras.teamId));
  }

  /**
   * The scope filter on the acting side, the star-player exclusion, and the
   * requirement that the match has at least one opposing side.
   */
  private nonStarEventsInScope(scope: FactScope) {
    return and(
      this.matchScopeFilter.build(scope),
      eq(positions.isStarPlayer, false),
      sql`exists (select 1 ${opposingSides})`,
    );
  }
}
