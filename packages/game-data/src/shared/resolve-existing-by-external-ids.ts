import type { ExternalId } from '@blood-bowl-tracker/api-contract';
import type { DbOrTx, PgColumn, PgTable } from '@blood-bowl-tracker/db';
import { and, eq, or } from '@blood-bowl-tracker/db';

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
 * Generic over the three column types (rather than typed as the bare `Column`
 * base), which keeps the selected fields' types deferred instead of widening
 * them to `unknown`, so the return needs no cast. The declared `number` and
 * `string` result types are trusted: the compiler does not check them against
 * the columns a caller passes.
 *
 * Each `existingRows` entry also carries the `ownerId` of the row it came from.
 * `insertMissingExternalIds` reads only the pair fields;
 * `resolveByExternalIds` and `TeamsService` use the per-pair owner without
 * issuing a second query.
 */
export interface ResolveExistingByExternalIdsOptions<
  TOwnerIdColumn extends PgColumn,
  TExternalSystemIdColumn extends PgColumn,
  TExternalIdColumn extends PgColumn,
> {
  db: DbOrTx;
  externalIdTable: PgTable;
  ownerIdColumn: TOwnerIdColumn;
  externalSystemIdColumn: TExternalSystemIdColumn;
  externalIdColumn: TExternalIdColumn;
  externalIds: readonly ExternalId[];
}

export async function resolveExistingByExternalIds<
  TOwnerIdColumn extends PgColumn,
  TExternalSystemIdColumn extends PgColumn,
  TExternalIdColumn extends PgColumn,
>(
  options: ResolveExistingByExternalIdsOptions<
    TOwnerIdColumn,
    TExternalSystemIdColumn,
    TExternalIdColumn
  >,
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

  // The row fields' deferred generic types are constrained to `never`, which
  // is what lets them satisfy the return type and what the rule reports.
  /* eslint-disable @typescript-eslint/no-unsafe-never */
  return {
    ownerIds: [...new Set(rows.map((r) => r.ownerId))],
    existingRows: rows.map((r) => ({
      ownerId: r.ownerId,
      externalSystemId: r.externalSystemId,
      externalId: r.externalId,
    })),
  };
  /* eslint-enable @typescript-eslint/no-unsafe-never */
}
