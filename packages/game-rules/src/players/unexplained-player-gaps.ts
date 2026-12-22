import type { IncompletePlayerColumn } from './incomplete-player-gaps';

/** One kind of unexplained data: the column is set, but not to 0. */
export interface UnexplainedPlayerGap {
  column: IncompletePlayerColumn;
  test: 'ne0';
}

/**
 * What marks a player's imported data as present but unexplained; a player
 * matching ANY entry counts. A non-zero `spp_adjustment` is SPP the player's
 * imported match events do not account for. A NULL one does not match: it is
 * missing data, which INCOMPLETE_PLAYER_GAPS covers.
 *
 * Kept apart from INCOMPLETE_PLAYER_GAPS because a manual fill cannot supply
 * what is unexplained: only `/debugincompleteimport` reads this list, never
 * the fill or the manual-import planner. Which players it applies to (TP
 * players, never star players) is applied by the readers, not here.
 */
export const UNEXPLAINED_PLAYER_GAPS: readonly UnexplainedPlayerGap[] = [
  { column: 'spp_adjustment', test: 'ne0' },
];
