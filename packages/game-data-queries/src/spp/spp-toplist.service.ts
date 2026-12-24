import type { Db } from '@blood-bowl-tracker/db';
import {
  and,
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
} from '@blood-bowl-tracker/db';
import type { FactScope } from '@blood-bowl-tracker/game-data';
import { MatchScopeFilterService } from '@blood-bowl-tracker/game-data';
import { Inject, Injectable } from '@nestjs/common';

/**
 * Players ranked by the per-event SPP awards stored on
 * `match_events.spp_value`. Only events where the player is the ACTING
 * participant count, the same rule as `SppTotalsService` in `game-data`.
 */
@Injectable()
export class SppToplistService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly matchScopeFilter: MatchScopeFilterService,
  ) {}

  /**
   * Players ranked by the SPP they earned *within a scope*, most first.
   *
   * Used for the competition- and match-category-scoped SPP toplist, where
   * `players.spp_total` cannot be used: it includes manual adjustments whose
   * originating match — and therefore competition or category — is unknown,
   * so an adjustment cannot be attributed to a narrower scope than the
   * player's own era. Summing the per-event values is the attributable part.
   *
   * Unlike every `count*` query on this join graph there is no action-type
   * restriction: SPP-earning events are not one fixed type set. Players whose
   * scoped sum is 0 are dropped (`HAVING ... <> 0`, not `> 0`: SPP values are
   * never negative in practice, but excluding "not zero" rather than
   * "positive" costs nothing and doesn't silently hide a negative sum if that
   * assumption is ever wrong), mirroring the null-`spp_total` exclusion on
   * the stored-total path.
   *
   * Star players are excluded, matching every other cross-player ranking: a
   * star has one `players` row per hire, so they would occupy several slots,
   * and stars dominate SPP rankings by nature.
   */
  topPlayersBySppSum(
    scope: FactScope,
    limit: number,
  ): Promise<{ playerId: number; name: string; count: number }[]> {
    const total = sql<number>`coalesce(sum(${matchEvents.sppValue}), 0)::int`;
    return this.db
      .select({ playerId: players.id, name: players.name, count: total })
      .from(matchEvents)
      .innerJoin(players, eq(players.id, matchEvents.actingPlayerId))
      .innerJoin(matchTeams, eq(matchTeams.id, matchEvents.actingMatchTeamId))
      .innerJoin(matches, eq(matches.id, matchTeams.matchId))
      .innerJoin(teamEras, eq(teamEras.id, matchTeams.teamEraId))
      .innerJoin(eras, eq(eras.id, teamEras.eraId))
      .innerJoin(positions, eq(positions.id, players.positionId))
      .where(
        and(
          isPlayed(matches),
          this.matchScopeFilter.build(scope),
          eq(positions.isStarPlayer, false),
        ),
      )
      .groupBy(players.id, players.name)
      .having(ne(total, 0))
      .orderBy(desc(total))
      .limit(limit);
  }
}
