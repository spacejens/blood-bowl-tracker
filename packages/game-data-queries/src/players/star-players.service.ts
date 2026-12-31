import type { Db } from '@blood-bowl-tracker/db';
import {
  and,
  asc,
  coaches,
  count,
  countDistinct,
  DB,
  desc,
  eq,
  ilike,
  inArray,
  players,
  positions,
  races,
  teamEras,
  teams,
} from '@blood-bowl-tracker/db';
import { Inject, Injectable } from '@nestjs/common';

import { LikePatternService } from '../shared/like-pattern.service';

/**
 * A star player's identity. A star is not a `players` row: it is a
 * `positions` row with `is_star_player = true`, and every time a team hires
 * that star a *new* `players` row is created pointing at the same position.
 * So a star's id is its `positions.id`, and its display name is
 * `positions.name`.
 */
export interface StarPlayerIdentity {
  positionId: number;
  name: string;
}

/**
 * One team that has hired a given star, with how many times it did so.
 * `hireCount` is summed across every era the team has existed in: a team can
 * re-hire the same star season after season, and TP additionally creates a
 * fresh hire row per match inducement, so the per-era split carries no
 * meaning a reader would want. This is a deliberate product decision, not a
 * simplification.
 */
export interface StarPlayerHire {
  teamId: number;
  teamName: string;
  raceName: string;
  coachName: string;
  hireCount: number;
}

/**
 * One star position and how many times it has been hired in total, across
 * every team and every era. Each hire is its own `players` row pointing at the
 * star's `positions` row (see `StarPlayerIdentity`), so the total is simply a
 * count of those rows.
 */
export interface StarPlayerHireCount {
  positionId: number;
  name: string;
  count: number;
}

/**
 * One star position and how many distinct teams have ever hired it, across
 * every era. A team that re-hires the same star across multiple eras (or
 * multiple times within one era) counts once — this measures how widely a
 * star gets used, not how often, mirroring `listHiresByTeam`'s "one row per
 * team, not per team era" grouping.
 */
export interface StarPlayerDistinctTeamsHiredCount {
  positionId: number;
  name: string;
  count: number;
}

/**
 * How often one star has been hired and by how many distinct teams, across
 * every era. Both are 0 for a star nobody has hired.
 */
export interface StarPlayerHireTotals {
  hireCount: number;
  teamCount: number;
}

/**
 * Read-only queries about star player identities, as opposed to
 * `PlayersQueriesService`'s queries about individual `players` rows. Its own
 * service because that is the honest boundary.
 *
 * A star can in principle have more than one `positions` row if two import
 * sources minted separate rows for the same name; every method here keys off
 * `positions.id`, so such a pair reads as two stars. That is the existing
 * data model's behaviour (`tools/review-player` treats it the same way), not
 * something this service tries to paper over.
 *
 * A star position has a schema path to a league (`positions_race_eras` ->
 * `race_eras` -> `eras.league_id`), but the "star player exception"
 * (`tools/import-bbl`'s position-race-era importer) links every star as
 * available in essentially every era its races span, so that path would not
 * meaningfully narrow a league/era-scoped query. `listAll()` is therefore
 * unscoped rather than using it.
 */
@Injectable()
export class StarPlayersService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly likePattern: LikePatternService,
  ) {}

  /**
   * The star identity for one position id, or `undefined` when that position
   * does not exist or is a regular (non-star) position. The
   * `is_star_player` filter is what stops a regular position id typed into
   * the slash command from rendering a bogus "star" deepdive.
   */
  async findById(positionId: number): Promise<StarPlayerIdentity | undefined> {
    const rows = await this.db
      .select({ positionId: positions.id, name: positions.name })
      .from(positions)
      .where(
        and(eq(positions.id, positionId), eq(positions.isStarPlayer, true)),
      );
    return rows[0];
  }

  /**
   * Every team that has ever hired this star, most hires first, ties broken
   * by team name so the order is stable across calls. One row per team, not
   * per team era: the `group by` folds a team's hires across all of its eras
   * into a single total.
   */
  listHiresByTeam(positionId: number): Promise<StarPlayerHire[]> {
    return this.db
      .select({
        teamId: teams.id,
        teamName: teams.name,
        raceName: races.name,
        coachName: coaches.name,
        hireCount: count(players.id),
      })
      .from(players)
      .innerJoin(teamEras, eq(teamEras.id, players.teamEraId))
      .innerJoin(teams, eq(teams.id, teamEras.teamId))
      .innerJoin(races, eq(races.id, teams.raceId))
      .innerJoin(coaches, eq(coaches.id, teams.coachId))
      .where(eq(players.positionId, positionId))
      .groupBy(teams.id, teams.name, races.name, coaches.name)
      .orderBy(desc(count(players.id)), asc(teams.name));
  }

  /**
   * Name-prefix search backing `/deepdive`'s star-player autocomplete. It
   * cannot reuse `PlayersQueriesService.searchByNamePrefix`, which deliberately
   * excludes stars (a popular star would otherwise appear once per hiring
   * team). Searching `positions` directly gives exactly one choice per star
   * identity with no grouping needed.
   *
   * Every star position is offered, hired or not: the imported catalog
   * includes TP's official per-rules-set star list, so a star with no hires
   * yet is a real, published star rather than a stray row, and hiding it
   * would hide most of the catalog.
   */
  searchByNamePrefix(
    prefix: string,
    limit: number,
  ): Promise<StarPlayerIdentity[]> {
    return this.db
      .select({ positionId: positions.id, name: positions.name })
      .from(positions)
      .where(
        and(
          eq(positions.isStarPlayer, true),
          ilike(positions.name, `${this.likePattern.escape(prefix)}%`),
        ),
      )
      .orderBy(asc(positions.name))
      .limit(limit);
  }

  /**
   * The star identity behind one individual hire, or `undefined` when that
   * player is a regular player. Lets the regular player deepdive offer a
   * cross-link to the star deepdive without `PlayersQueriesService.findById`
   * having to grow two more columns.
   */
  async findByPlayerId(
    playerId: number,
  ): Promise<StarPlayerIdentity | undefined> {
    const rows = await this.db
      .select({ positionId: positions.id, name: positions.name })
      .from(players)
      .innerJoin(positions, eq(positions.id, players.positionId))
      .where(and(eq(players.id, playerId), eq(positions.isStarPlayer, true)));
    return rows[0];
  }

  /**
   * Every known star player, name-ascending — the whole imported catalog,
   * hired or not, for the same reason `searchByNamePrefix` does not filter
   * on hires. Not itself scoped by league/era/competition, unlike
   * `ErasQueriesService.listErasWithLeague`/`TrophiesQueriesService.listAllWithLeague` — see
   * this class's own doc comment for why a league/era-scoped query over stars
   * would not be meaningful.
   */
  listAll(): Promise<StarPlayerIdentity[]> {
    return this.db
      .select({ positionId: positions.id, name: positions.name })
      .from(positions)
      .where(eq(positions.isStarPlayer, true))
      .orderBy(asc(positions.name));
  }

  /**
   * The most-hired star players, most hires first, ties broken by star name so
   * the order is stable across calls. One row per star position, counting every
   * hire by every team in every era.
   *
   * The inner join to `players` already requires at least one hire, so a
   * never-hired star correctly does not appear in a hire toplist. Unscoped
   * for the same reason `listAll` is — see this class's doc comment.
   */
  countTotalHires(limit: number): Promise<StarPlayerHireCount[]> {
    return this.db
      .select({
        positionId: positions.id,
        name: positions.name,
        count: count(players.id),
      })
      .from(players)
      .innerJoin(positions, eq(positions.id, players.positionId))
      .where(eq(positions.isStarPlayer, true))
      .groupBy(positions.id, positions.name)
      .orderBy(desc(count(players.id)), asc(positions.name))
      .limit(limit);
  }

  /**
   * The star players hired by the most distinct teams, most teams first, ties
   * broken by star name so the order is stable across calls. One row per star
   * position; `count` is the number of distinct teams that have ever hired
   * that star, not the number of hires (see
   * `StarPlayerDistinctTeamsHiredCount`).
   *
   * The inner join to `players` already requires at least one hire, so a
   * never-hired star correctly does not appear in a hire toplist. Unscoped
   * for the same reason `countTotalHires` is — see this class's doc comment.
   */
  countDistinctTeamsHired(
    limit: number,
  ): Promise<StarPlayerDistinctTeamsHiredCount[]> {
    return this.db
      .select({
        positionId: positions.id,
        name: positions.name,
        count: countDistinct(teams.id),
      })
      .from(players)
      .innerJoin(positions, eq(positions.id, players.positionId))
      .innerJoin(teamEras, eq(teamEras.id, players.teamEraId))
      .innerJoin(teams, eq(teams.id, teamEras.teamId))
      .where(eq(positions.isStarPlayer, true))
      .groupBy(positions.id, positions.name)
      .orderBy(desc(countDistinct(teams.id)), asc(positions.name))
      .limit(limit);
  }

  /**
   * Hire totals for a batch of stars, keyed by position id. The hires are
   * outer joined, so a star nobody has hired is reported with zeros, while an
   * id that is no star position is left out. An empty id list short-circuits
   * rather than issuing an empty `inArray`.
   */
  async getHireTotalsByPositionIds(
    positionIds: number[],
  ): Promise<Map<number, StarPlayerHireTotals>> {
    if (positionIds.length === 0) {
      return new Map();
    }
    const rows = await this.db
      .select({
        positionId: positions.id,
        hireCount: count(players.id),
        teamCount: countDistinct(teamEras.teamId),
      })
      .from(positions)
      .leftJoin(players, eq(players.positionId, positions.id))
      .leftJoin(teamEras, eq(teamEras.id, players.teamEraId))
      .where(
        and(
          inArray(positions.id, positionIds),
          eq(positions.isStarPlayer, true),
        ),
      )
      .groupBy(positions.id);
    return new Map(
      rows.map(({ positionId, hireCount, teamCount }) => [
        positionId,
        { hireCount, teamCount },
      ]),
    );
  }
}
