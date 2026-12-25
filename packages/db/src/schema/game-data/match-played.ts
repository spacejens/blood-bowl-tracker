import type { SQL } from 'drizzle-orm';
import { isNotNull, isNull, sql } from 'drizzle-orm';
import type { BuildAliasTable } from 'drizzle-orm/pg-core';

import type { matches } from './matches';

/**
 * The `matches` table, or an `alias()` of it: anything with the columns that
 * say whether a match is played or removed.
 */
type MatchesTable = Pick<
  typeof matches | BuildAliasTable<typeof matches, string>,
  'playedAt' | 'removed'
>;

/**
 * Narrows a query to matches that have been played. A match is played exactly
 * when `played_at` is set (see `matches.ts`). Every query that reads
 * `matches` applies this, {@link isUpcoming} or {@link isUnplayed}; the
 * `local/no-raw-matches-table` lint rule enforces it. The helpers in this
 * file are loose functions rather than a service because each only builds a
 * SQL fragment stating what this table's own columns mean (CLAUDE.md
 * "Service vs. loose function", case 6).
 */
export function isPlayed(table: MatchesTable): SQL {
  return isNotNull(table.playedAt);
}

/**
 * Narrows a query to matches still to be played: not played yet, and not
 * removed by their source.
 */
export function isUpcoming(table: MatchesTable): SQL {
  return sql`(${table.playedAt} is null and not ${table.removed})`;
}

/**
 * Narrows a query to every match with no played time, removed ones included.
 * For writers that must still find a removed match; a reader showing matches
 * to come uses {@link isUpcoming}.
 */
export function isUnplayed(table: MatchesTable): SQL {
  return isNull(table.playedAt);
}

/**
 * `played_at` typed as a non-null `Date`, for selecting it in a query already
 * narrowed by {@link isPlayed}. Decodes through the column itself, so the
 * value is the same `Date` drizzle returns for the column.
 */
export function playedAtOf(table: MatchesTable): SQL<Date> {
  return sql`${table.playedAt}`.mapWith(table.playedAt);
}
