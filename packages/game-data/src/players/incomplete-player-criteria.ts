import type { PgColumn, SQL } from '@blood-bowl-tracker/db';
import {
  eq,
  exists,
  externalSystems,
  isNull,
  ne,
  playerExternalIds,
  players,
  sql,
} from '@blood-bowl-tracker/db';
import { TP_EXTERNAL_SYSTEM_NAME } from '@blood-bowl-tracker/domain-enums';
import type { IncompletePlayerColumn } from '@blood-bowl-tracker/game-rules';
import {
  INCOMPLETE_PLAYER_GAPS,
  UNEXPLAINED_PLAYER_GAPS,
} from '@blood-bowl-tracker/game-rules';

/** Each gap column as the drizzle `players` column it names. */
const PLAYER_COLUMNS: Readonly<Record<IncompletePlayerColumn, PgColumn>> = {
  move: players.move,
  strength: players.strength,
  agility: players.agility,
  armour: players.armour,
  spp_total: players.sppTotal,
  spp_adjustment: players.sppAdjustment,
  status: players.status,
};

/**
 * game-rules' INCOMPLETE_PLAYER_GAPS as drizzle conditions over `players`;
 * a player matching ANY entry is incomplete. Star players are excluded by
 * each query, not here.
 */
export const INCOMPLETE_PLAYER_CRITERIA: readonly SQL[] =
  INCOMPLETE_PLAYER_GAPS.map(({ column, test }) =>
    test === 'eq0'
      ? eq(PLAYER_COLUMNS[column], 0)
      : isNull(PLAYER_COLUMNS[column]),
  );

/**
 * Whether the `players` row has a TP external id. A subquery rather than a
 * join, so a player with several external ids is still one row.
 */
const HAS_TP_EXTERNAL_ID = exists(
  sql`(select 1 from ${playerExternalIds} inner join ${externalSystems} on ${eq(externalSystems.id, playerExternalIds.externalSystemId)} where ${eq(playerExternalIds.playerId, players.id)} and ${eq(externalSystems.name, TP_EXTERNAL_SYSTEM_NAME)})`,
);

/**
 * game-rules' UNEXPLAINED_PLAYER_GAPS as drizzle conditions over `players`,
 * each limited to TP players; a player matching ANY entry has unexplained
 * data. BBL players are left out because BBL's own data model did not handle
 * every case and special rule of its time, so adjustments are expected there.
 * Star players are excluded by each query, not here.
 *
 * For `/debugincompleteimport` only: a manual fill cannot supply this data,
 * so the fill and the manual-import planner read INCOMPLETE_PLAYER_CRITERIA
 * alone.
 */
export const UNEXPLAINED_PLAYER_CRITERIA: readonly SQL[] =
  UNEXPLAINED_PLAYER_GAPS.map(
    ({ column }) =>
      sql`(${ne(PLAYER_COLUMNS[column], 0)} and ${HAS_TP_EXTERNAL_ID})`,
  );
