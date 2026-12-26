import { defined } from '@blood-bowl-tracker/test-support';

/** What this package's e2e specs connect with, from the shared harness. */
export { connectTestDb } from '@blood-bowl-tracker/db/test-helpers';

/** The row a single-row `insert(...).returning()` gives back. */
export async function insertOne<T>(rows: Promise<T[]>): Promise<T> {
  return defined((await rows)[0]);
}
