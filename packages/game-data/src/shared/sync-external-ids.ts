import type { ExternalId } from '@blood-bowl-tracker/api-contract';
import type { DbOrTx, InferInsertModel, PgTable } from '@blood-bowl-tracker/db';
import { asBaseTable } from '@blood-bowl-tracker/db';

/**
 * Insert the external-id pairings an entity does not already have, skipping the
 * database entirely when there are none. Shared by every game-data `upsert()`:
 * they differ only in the join table and the name of its owner FK column, and
 * the caller supplies both by closing over the owner id in `buildRow` — so the
 * helper never needs to know what the column is called.
 *
 * Kept internal to this package (not re-exported from index.ts).
 */
export interface InsertMissingExternalIdsOptions<T extends PgTable> {
  db: DbOrTx;
  externalIdTable: T;
  existingRows: readonly ExternalId[];
  externalIds: readonly ExternalId[];
  buildRow: (externalId: ExternalId) => InferInsertModel<T>;
}

export async function insertMissingExternalIds<T extends PgTable>(
  options: InsertMissingExternalIdsOptions<T>,
): Promise<void> {
  const { db, externalIdTable, existingRows, externalIds, buildRow } = options;
  const existingPairs = new Set(
    existingRows.map((r) => `${r.externalSystemId}:${r.externalId}`),
  );
  // A pair requested twice must be inserted once: both copies would land in
  // one INSERT and trip the unique constraint on their own.
  const newExternalIds: ExternalId[] = [];
  for (const e of externalIds) {
    const pair = `${e.externalSystemId}:${e.externalId}`;
    if (!existingPairs.has(pair)) {
      existingPairs.add(pair);
      newExternalIds.push(e);
    }
  }

  if (newExternalIds.length > 0) {
    // asBaseTable: `.values()` cannot type-check against a still-generic
    // table; see asBaseTable's doc comment.
    await db
      .insert(asBaseTable(externalIdTable))
      .values(newExternalIds.map(buildRow));
  }
}
