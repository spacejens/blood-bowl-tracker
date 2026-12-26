import type { Db, PgAsyncSelectBase } from '@blood-bowl-tracker/db';
import {
  and,
  DB,
  eq,
  eras,
  playerExternalIds,
  players,
  positions,
  teamEras,
  teams,
} from '@blood-bowl-tracker/db';
import { Inject, Injectable } from '@nestjs/common';

/** The six columns of the player projection. */
const PLAYER_PROJECTION = {
  playerId: players.id,
  externalId: playerExternalIds.externalId,
  playerName: players.name,
  teamName: teams.name,
  positionName: positions.name,
  eraName: eras.name,
};

/**
 * The unfinished query `base()` returns, open to further joins and clauses.
 * Every join is an inner join, so no column is nullable. The `Omit` matches
 * the shape drizzle's own join methods return.
 */
export type PlayerProjectionQuery = Omit<
  PgAsyncSelectBase<
    'players',
    typeof PLAYER_PROJECTION,
    'partial',
    Record<string, 'not-null'> &
      Record<
        'players' | 'team_eras' | 'teams' | 'eras' | 'positions',
        'not-null'
      >
  >,
  never
>;

/**
 * The six-column player projection (`playerId`, `externalId`, `playerName`,
 * `teamName`, `positionName`, `eraName`) joined across `players`,
 * `playerExternalIds`, `teamEras`, `teams`, `eras` and `positions` — shared
 * by every query that needs "what a source's external id resolves to in the
 * database". It is shared by `PlayerLookupService`'s override lookup and by the
 * stratifiers' samples, which apply their own `.where()` / `.orderBy()` /
 * `.limit()`. The SPP-discrepancy stratum is the exception: it needs a grouped
 * join on `match_events`, so it selects the same columns in its own query.
 */
@Injectable()
export class PlayerProjectionQueryService {
  constructor(@Inject(DB) private readonly db: Db) {}

  base(externalSystemId: number): PlayerProjectionQuery {
    return this.db
      .select(PLAYER_PROJECTION)
      .from(players)
      .innerJoin(
        playerExternalIds,
        and(
          eq(playerExternalIds.playerId, players.id),
          eq(playerExternalIds.externalSystemId, externalSystemId),
        ),
      )
      .innerJoin(teamEras, eq(teamEras.id, players.teamEraId))
      .innerJoin(teams, eq(teams.id, teamEras.teamId))
      .innerJoin(eras, eq(eras.id, teamEras.eraId))
      .innerJoin(positions, eq(positions.id, players.positionId));
  }
}
