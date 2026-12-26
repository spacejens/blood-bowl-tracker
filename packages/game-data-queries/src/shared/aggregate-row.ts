/**
 * The one row of an aggregate query without `GROUP BY`, such as a count.
 * Postgres always returns exactly one row for such a query, also when nothing
 * matches, so a missing row means the query is not the aggregate its caller
 * took it for.
 */
export function aggregateRow<T>(rows: T[]): T {
  const row = rows.at(0);
  if (row === undefined) {
    throw new Error('An aggregate query returned no row.');
  }
  return row;
}
