import type { ExternalId } from '@blood-bowl-tracker/api-contract';
import type { DbOrTx, PgTable } from '@blood-bowl-tracker/db';
import { and, eq, or } from '@blood-bowl-tracker/db';

import type { NumberIdColumn, StringIdColumn } from './external-id-columns';

/**
 * Find the entity, if any, that the given external ids already identify.
 *
 * Shared by `upsertByExternalIds`, `resolveByExternalIds` and the services
 * that need only the lookup: it is identical across all entities apart from
 * the join table and its column names. What the answer means is left to the
 * caller.
 *
 * `ownerIds` preserves first-seen order, because the upsert conflict messages
 * render it. More than one means the external ids disagree about which entity
 * they name; the caller decides what that means.
 *
 * The column types state what each column holds, so the compiler rejects a
 * column of the wrong kind and infers the selected rows without a cast. It does
 * not check that the columns belong to `externalIdTable`.
 *
 * Each `existingRows` entry also carries the `ownerId` of the row it came from.
 * `insertMissingExternalIds` reads only the pair fields;
 * `resolveByExternalIds` and `TeamsService` use the per-pair owner without
 * issuing a second query.
 */
export interface ResolveExistingByExternalIdsOptions {
  db: DbOrTx;
  externalIdTable: PgTable;
  ownerIdColumn: NumberIdColumn;
  /** The join table's column saying which external system an id comes from. */
  externalSystemIdColumn: NumberIdColumn;
  /** The join table's column holding the entity's identifier within that system. */
  externalIdColumn: StringIdColumn;
  externalIds: readonly ExternalId[];
}

export async function resolveExistingByExternalIds(
  options: ResolveExistingByExternalIdsOptions,
): Promise<{
  ownerIds: number[];
  existingRows: (ExternalId & { ownerId: number })[];
}> {
  const {
    db,
    externalIdTable,
    ownerIdColumn,
    externalSystemIdColumn,
    externalIdColumn,
    externalIds,
  } = options;
  if (externalIds.length === 0) {
    return { ownerIds: [], existingRows: [] };
  }

  const rows = await db
    .select({
      ownerId: ownerIdColumn,
      externalSystemId: externalSystemIdColumn,
      externalId: externalIdColumn,
    })
    .from(externalIdTable)
    .where(
      or(
        ...externalIds.map((e) =>
          and(
            eq(externalSystemIdColumn, e.externalSystemId),
            eq(externalIdColumn, e.externalId),
          ),
        ),
      ),
    );

  return {
    ownerIds: [...new Set(rows.map((r) => r.ownerId))],
    existingRows: rows.map((r) => ({
      ownerId: r.ownerId,
      externalSystemId: r.externalSystemId,
      externalId: r.externalId,
    })),
  };
}
