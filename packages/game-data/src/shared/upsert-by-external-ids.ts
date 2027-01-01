import type { ExternalId } from '@blood-bowl-tracker/api-contract';
import type {
  Db,
  DbOrTx,
  InferInsertModel,
  InferSelectModel,
  PgColumn,
  PgTable,
  SQL,
} from '@blood-bowl-tracker/db';
import {
  asBaseTable,
  eq,
  getTableColumns,
  getTableName,
  isUniqueViolationOn,
} from '@blood-bowl-tracker/db';

import type { NumberIdColumn, StringIdColumn } from './external-id-columns';
import { MissingRequiredFieldError } from './missing-required-field-error';
import { resolveExistingByExternalIds } from './resolve-existing-by-external-ids';
import { insertMissingExternalIds } from './sync-external-ids';
import type { UpsertConflictError } from './upsert-conflict-error';

/**
 * Column values for an upsert, where a key holding `undefined` is accepted and
 * means the same as leaving it out: `upsertByExternalIds` strips such keys
 * before the database is touched. Allowing both lets each entity service pass
 * its payload's optional fields straight through.
 */
type UpsertValues<TTable extends PgTable> = {
  [K in keyof InferInsertModel<TTable>]?:
    InferInsertModel<TTable>[K] | undefined;
};

/**
 * Everything the shared upsert preamble needs. The two table type parameters
 * keep `values` checked against the entity table and the returned `row`
 * strongly typed per call site (structurally the db package's row type).
 */
export interface UpsertByExternalIdsOptions<
  TEntityTable extends PgTable,
  TExternalIdTable extends PgTable,
> {
  db: Db;
  /** The entity table to insert into / update (e.g. `eras`). */
  entityTable: TEntityTable;
  /** The entity table's primary-key column, for the update WHERE (e.g. `eras.id`). */
  entityIdColumn: PgColumn;
  /**
   * Column values for the insert/update (e.g. `{ name, leagueId, ... }`).
   *
   * Partial by design: a key with value `undefined` means "this payload says
   * nothing about that column". Such keys are stripped before the database is
   * touched, so an update leaves the stored value alone (overlay semantics).
   * A key present with value `null` is a real write of `null`, which is how a
   * caller actively clears a nullable column.
   */
  values: UpsertValues<TEntityTable>;
  /**
   * Column values (plain values or SQL expressions) written only when this
   * upsert updates an existing row; they replace the same key in `values` on
   * that path. Lets an update compute a column from the row's own stored
   * state within the single UPDATE statement, which is race-safe where a
   * read-then-write would not be. An insert ignores them. `undefined` keys
   * are stripped exactly as in `values`.
   */
  updateOnlyValues?: {
    [K in keyof InferInsertModel<TEntityTable>]?:
      InferInsertModel<TEntityTable>[K] | SQL | undefined;
  };
  /**
   * Column values written only when this upsert creates the row, and ignored
   * when it updates an existing one. Used for a field whose stored value is
   * curated elsewhere once the row exists — a source importer's name for a
   * coach, say — so a re-run creates the row with the source's value but
   * never overwrites the curated one. A key also present in `values` takes
   * `values`' value. `undefined` keys are stripped exactly as in `values`.
   */
  createOnlyValues?: UpsertValues<TEntityTable>;
  /** The external-id join table (e.g. `eraExternalIds`). */
  externalIdTable: TExternalIdTable;
  /** The owner FK column on the join table (e.g. `eraExternalIds.eraId`). */
  ownerIdColumn: NumberIdColumn;
  /** The join table's column saying which external system an id comes from. */
  externalSystemIdColumn: NumberIdColumn;
  /** The join table's column holding the entity's identifier within that system. */
  externalIdColumn: StringIdColumn;
  externalIds: readonly ExternalId[];
  /** The entity's own conflict-error subclass, thrown on a >1-owner match. */
  ConflictErrorClass: new (message: string) => UpsertConflictError;
  /** Lowercase plural entity label for the conflict message (e.g. `eras`). */
  entityLabelPlural: string;
  /** Builds one join-table insert row from the new/updated owner id and one external id. */
  buildExternalIdRow: (
    ownerId: number,
    externalId: ExternalId,
  ) => InferInsertModel<TExternalIdTable>;
  /**
   * Optional extra conflict check for the single-matched-owner case (the
   * >1-owner case already throws on its own, below). Some entities encode a
   * distinction — e.g. a position's `isStarPlayer` — that the external-id
   * match alone cannot see: an id that legitimately names a star position can
   * happen to collide with an already-upserted *regular* position's row (or
   * vice versa), and applying the update would silently overwrite that row's
   * identity rather than updating the entity the id actually names.
   *
   * Given the row the single matched owner id currently points at and the
   * (already-`undefined`-stripped) incoming `values`, return `true` when
   * applying `values` to that row would be such a silent corruption rather
   * than a legitimate update. When it returns `true`,
   * `ConflictErrorClass` is thrown instead of writing the update, exactly
   * like the >1-owner case.
   *
   * Left undefined by every entity that has no such distinction to protect —
   * the extra `select` this triggers only runs for entities that opt in.
   */
  detectSemanticConflict?: (
    existingRow: InferSelectModel<TEntityTable>,
    values: Partial<InferInsertModel<TEntityTable>>,
  ) => boolean;
  /**
   * Optional extra writes that belong to the same upsert as the entity row —
   * e.g. replacing the rows of a junction table the entity owns. Called once
   * the entity row and its missing external ids are written, on the same
   * transaction handle and before that transaction commits, so the hook's
   * writes commit or roll back together with the entity's own.
   *
   * The hook runs *inside* the retry loop, so a lost external-id race
   * re-runs it from scratch against the reconciled row, exactly as it re-runs
   * the rest of the sequence — a caller needing atomicity therefore never has
   * to open its own outer transaction (which would have meant giving up the
   * retry, since retrying is only safe for a transaction this helper owns).
   *
   * Receives the written row and, when `readPreviousRow` is set and this
   * upsert updated an existing row, that row as it stood before the update;
   * `previous` is `undefined` in every other case.
   */
  afterUpsert?: (
    tx: DbOrTx,
    row: InferSelectModel<TEntityTable>,
    previous: InferSelectModel<TEntityTable> | undefined,
  ) => Promise<void>;
  /**
   * When true and the upsert updates an existing row, that row is read
   * `FOR UPDATE` before the write and handed to `afterUpsert` as `previous`,
   * so a hook can react to what changed. Off by default: the extra locking
   * read only runs for callers that ask for it.
   */
  readPreviousRow?: boolean;
}

/**
 * A copy of `values` without the keys whose value is `undefined`. Keys holding
 * `null` survive — `null` is a value being written, `undefined` is the absence
 * of any instruction about that column.
 *
 * Module-private helper of `upsertByExternalIds`, which is itself the
 * "generic over entity/table type" exception to the services-not-functions
 * convention (see CLAUDE.md): it cannot receive an injected collaborator.
 */
function stripUndefined(
  values: Record<string, unknown>,
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(values).filter(([, value]) => value !== undefined),
  );
}

/** One initial attempt plus two retries. */
const MAX_UPSERT_ATTEMPTS = 3;

/**
 * Property names of every column the table requires on INSERT that `supplied`
 * does not carry: NOT NULL, with no database-level default, and not the primary
 * key. A column with a database default (the `serial` primary key, the columns
 * `historyTrackedTable` injects, any declared with `.default()`) reports
 * `hasDefault`, so this predicate never flags a column that would have
 * populated itself. `competitions.competition_group_id` is NOT NULL with no
 * default, so creating a competition without a curated classification is caught
 * here and reported as a `MissingRequiredFieldError` rather than landing
 * silently in an arbitrary group.
 */
function missingRequiredColumns(
  entityTable: PgTable,
  supplied: Record<string, unknown>,
): string[] {
  return Object.entries(getTableColumns(entityTable))
    .filter(
      ([key, column]) =>
        column.notNull &&
        !column.hasDefault &&
        !column.primary &&
        !(key in supplied),
    )
    .map(([key]) => key);
}

/**
 * One attempt at the resolve -> conflict-guard -> insert-or-update ->
 * insert-missing-external-ids sequence. Every query is issued through
 * `handle`, so the caller can run the whole sequence inside a transaction and
 * have a failure anywhere roll back the entity row too.
 *
 * Module-private helper of `upsertByExternalIds`, which is itself the
 * "generic over entity/table type" exception to the services-not-functions
 * convention (see CLAUDE.md): it cannot receive an injected collaborator.
 */
async function runUpsertAttempt<
  TEntityTable extends PgTable,
  TExternalIdTable extends PgTable,
>(
  opts: UpsertByExternalIdsOptions<TEntityTable, TExternalIdTable>,
  handle: DbOrTx,
): Promise<{ row: InferSelectModel<TEntityTable>; created: boolean }> {
  const { ownerIds, existingRows } = await resolveExistingByExternalIds({
    ...opts,
    db: handle,
  });

  if (ownerIds.length > 1) {
    throw new opts.ConflictErrorClass(
      `External IDs matched multiple existing ${opts.entityLabelPlural}: ${ownerIds.join(', ')}`,
    );
  }

  const matchedId = ownerIds.at(0);
  const created = matchedId === undefined;

  const values = stripUndefined(opts.values);
  const updateValues = {
    ...values,
    ...stripUndefined(opts.updateOnlyValues ?? {}),
  };

  if (matchedId !== undefined && opts.detectSemanticConflict) {
    const existingRow = (
      (await handle
        .select()
        .from(asBaseTable(opts.entityTable))
        .where(
          eq(opts.entityIdColumn, matchedId),
        )) as InferSelectModel<TEntityTable>[]
    ).at(0);
    if (
      existingRow &&
      opts.detectSemanticConflict(
        existingRow,
        values as Partial<InferInsertModel<TEntityTable>>,
      )
    ) {
      throw new opts.ConflictErrorClass(
        `External id(s) matched an existing ${opts.entityLabelPlural} row (id ${matchedId}) whose stored data conflicts with the incoming values`,
      );
    }
  }

  // Read under a row lock, so an overlapping upsert of the same row waits
  // and then sees this one's result as its own previous row.
  const previous =
    !created && opts.readPreviousRow === true
      ? (
          (await handle
            .select()
            .from(asBaseTable(opts.entityTable))
            .where(eq(opts.entityIdColumn, ownerIds[0]))
            .for('update')) as InferSelectModel<TEntityTable>[]
        )[0]
      : undefined;

  let rows: InferSelectModel<TEntityTable>[];
  if (created) {
    const insertValues = {
      ...stripUndefined(opts.createOnlyValues ?? {}),
      ...values,
    };
    const missing = missingRequiredColumns(opts.entityTable, insertValues);
    if (missing.length > 0) {
      throw new MissingRequiredFieldError(
        `Cannot create new ${opts.entityLabelPlural}: missing required field(s): ${missing.join(', ')}`,
      );
    }
    // asBaseTable: `.values()` cannot type-check against a still-generic
    // table; see asBaseTable's doc comment. The widened table needs no cast
    // on the values.
    rows = (await handle
      .insert(asBaseTable(opts.entityTable))
      .values(insertValues)
      .returning()) as InferSelectModel<TEntityTable>[];
  } else if (Object.keys(updateValues).length === 0) {
    // Nothing to write: drizzle rejects `.set({})`, and there is nothing to
    // change anyway. Read the row back so `{ row, created }` is unaffected.
    rows = (await handle
      .select()
      .from(asBaseTable(opts.entityTable))
      .where(
        eq(opts.entityIdColumn, ownerIds[0]),
      )) as InferSelectModel<TEntityTable>[];
  } else {
    rows = (await handle
      .update(opts.entityTable)
      .set(updateValues as unknown as InferInsertModel<TEntityTable>)
      .where(eq(opts.entityIdColumn, ownerIds[0]))
      .returning()) as InferSelectModel<TEntityTable>[];
  }
  const row = rows.at(0);
  if (row === undefined) {
    throw new Error(`Upsert of ${opts.entityLabelPlural} found no row.`);
  }
  const ownerId = (row as { id: number }).id;

  await insertMissingExternalIds({
    db: handle,
    externalIdTable: opts.externalIdTable,
    existingRows,
    externalIds: opts.externalIds,
    buildRow: (externalId) => opts.buildExternalIdRow(ownerId, externalId),
  });

  await opts.afterUpsert?.(handle, row, previous);

  return { row, created };
}

/**
 * The shared preamble of every game-data `upsert()`; callers keep only their
 * divergent tail.
 *
 * The whole sequence runs in one transaction because the entity row and its
 * external-id rows must commit or roll back together — committing the entity
 * alone leaves a row nothing points at, which no later upsert can ever find
 * or reuse.
 *
 * Losing the external-id unique-constraint race is not the caller's problem:
 * the transaction rolls back and the attempt re-runs up to
 * `MAX_UPSERT_ATTEMPTS` times, rethrowing the last violation only if every
 * attempt loses. `created` is `false` on a successful retry.
 *
 * `values` is partial: keys whose value is `undefined` are stripped before the
 * database sees them, so an update never overwrites a column the payload said
 * nothing about, while an explicit `null` still writes `null`. A caller's
 * `createOnlyValues` join `values` on insert only; an update never sees them.
 *
 * A caller with further writes of its own that must land in the same
 * transaction supplies `afterUpsert` rather than opening an outer transaction
 * around this call: the hook runs inside both this transaction and this retry
 * loop, so it keeps the atomicity guarantee without giving up the retry.
 */
export async function upsertByExternalIds<
  TEntityTable extends PgTable,
  TExternalIdTable extends PgTable,
>(
  opts: UpsertByExternalIdsOptions<TEntityTable, TExternalIdTable>,
): Promise<{ row: InferSelectModel<TEntityTable>; created: boolean }> {
  const externalIdTableName = getTableName(opts.externalIdTable);

  let lastViolation: unknown;
  for (let attempt = 1; attempt <= MAX_UPSERT_ATTEMPTS; attempt++) {
    try {
      return await opts.db.transaction(
        async (tx) => await runUpsertAttempt(opts, tx),
      );
    } catch (error) {
      // Every external-id join table has exactly one unique constraint
      // besides its primary key, so a violation on it is the lost race.
      if (!isUniqueViolationOn(error, externalIdTableName)) {
        throw error;
      }
      // A concurrent call committed this external id first, so this attempt's
      // entity insert has just been rolled back with the transaction. Retry
      // from the top: the fresh resolve now sees the winner's committed row
      // and takes the update path, reconciling onto it rather than leaving a
      // second, orphaned row behind.
      lastViolation = error;
    }
  }

  throw new Error(
    `Failed to upsert ${opts.entityLabelPlural} after ${MAX_UPSERT_ATTEMPTS} attempts: a concurrent writer kept winning the race on ${externalIdTableName}`,
    { cause: lastViolation },
  );
}
