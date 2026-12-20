import { sql } from 'drizzle-orm';

/**
 * Today's date in UTC, as SQL. The day boundary is pinned to UTC so whether an
 * era has ended never depends on the database session's TimeZone setting,
 * matching `EraEndDateService` in packages/game-rules.
 */
export const UTC_TODAY = sql`(now() at time zone 'UTC')::date`;
