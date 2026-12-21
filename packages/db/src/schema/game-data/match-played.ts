import type { SQL } from 'drizzle-orm';
import { isNotNull, isNull, sql } from 'drizzle-orm';

import type { matches } from './matches';

/**
 * The `matches` table, or an `alias()` of it: anything with its `playedAt`
 * column.
 */
type MatchesTable = Pick<typeof matches, 'playedAt'>;

/**
 * Narrows a query to matches that have been played. A match is played exactly
 * when `played_at` is set (see `matches.ts`). Every query that reads
 * `matches` applies this or {@link isUpcoming}; the
 * `local/no-raw-matches-table` lint rule enforces it. These are loose
 * functions rather than a service because each takes the table handle
 * explicitly and only returns a SQL fragment for the caller's own query
 * (CLAUDE.md "Service vs. loose function", case 1).
 */
export function isPlayed(table: MatchesTable): SQL {
  return isNotNull(table.playedAt);
}

/** Narrows a query to matches that have not been played yet. */
export function isUpcoming(table: MatchesTable): SQL {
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
