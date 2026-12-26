import type { Db, PgTable } from '@blood-bowl-tracker/db';
import { count } from '@blood-bowl-tracker/db';

import { aggregateRow } from './aggregate-row';

/**
 * Shared count query used by every game-data service's `countAll()`. Kept
 * internal to this package (not re-exported from index.ts): it removes the
 * duplicated `select({ count: count() }).from(table)` boilerplate without
 * introducing a repository layer.
 */
export async function countRows(db: Db, table: PgTable): Promise<number> {
  const rows = await db.select({ count: count() }).from(table);
  return aggregateRow(rows).count;
}
