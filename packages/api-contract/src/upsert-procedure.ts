import {
  type ContractProcedureBuilderWithInputOutput,
  type ErrorMap,
  type MergedErrorMap,
  oc,
} from '@orpc/contract';
import { z } from 'zod';

// The declared return types below are derived from these values with `typeof`,
// so they follow what the builders pass to zod and oRPC.
const createdShape = { created: z.boolean() };

const upsertErrors = {
  CONFLICT: { message: 'Conflicting external IDs' },
  BAD_REQUEST: { message: 'Missing required field(s) for a new entity' },
};

const badRequestOnlyErrors = {
  BAD_REQUEST: { message: 'Invalid payload for this entity' },
};

/** What oRPC's types use for "no errors declared" and "no metadata". */
type Empty = Record<never, never>;

/** The entity schema extended with the `created` flag. */
type UpsertOutput<TShape extends z.ZodRawShape> = z.ZodObject<
  z.core.util.Extend<TShape, z.core.util.Writeable<typeof createdShape>>
>;

/** An upsert contract procedure declaring the errors in `TErrors`. */
type UpsertProcedure<
  TInput extends z.ZodType,
  TShape extends z.ZodRawShape,
  TErrors extends ErrorMap,
> = ContractProcedureBuilderWithInputOutput<
  TInput,
  UpsertOutput<TShape>,
  TErrors,
  Empty
>;

/**
 * Builds the standard upsert contract procedure: an input schema, the shared
 * CONFLICT error (thrown when two external IDs resolve to two different rows)
 * and BAD_REQUEST error (thrown when a payload lands on the insert path
 * without every column the entity table requires), and an output that is the
 * entity schema extended with a `created` flag.
 */
export function upsertProcedure<
  TInput extends z.ZodType,
  TShape extends z.ZodRawShape,
>(
  inputSchema: TInput,
  entitySchema: z.ZodObject<TShape>,
): UpsertProcedure<TInput, TShape, MergedErrorMap<Empty, typeof upsertErrors>> {
  return oc
    .input(inputSchema)
    .errors(upsertErrors)
    .output(entitySchema.extend(createdShape));
}

/**
 * Upsert contract procedure WITHOUT the CONFLICT error. Used only by
 * externalSystems.upsert, which matches by name alone and so has no external
 * IDs to conflict between. The distinct name keeps this omission deliberate
 * and visible rather than an easy-to-miss flag.
 */
export function upsertProcedureWithoutConflict<
  TInput extends z.ZodType,
  TShape extends z.ZodRawShape,
>(
  inputSchema: TInput,
  entitySchema: z.ZodObject<TShape>,
): UpsertProcedure<TInput, TShape, Empty> {
  return oc.input(inputSchema).output(entitySchema.extend(createdShape));
}

/**
 * Upsert contract procedure with BAD_REQUEST but WITHOUT the CONFLICT error.
 * Used only by trophyAwards.upsert: its natural key is enforced by a database
 * unique constraint (see
 * packages/db/src/schema/game-data/trophy-awards.ts), so more than one
 * existing row can never match and there is nothing to conflict
 * between — but the upsert can still reject a payload whose player id does
 * not fit the trophy's recipient kind, which is a BAD_REQUEST. Distinct from
 * `upsertProcedureWithoutConflict` (which declares no errors at all) so
 * neither omission is an easy-to-miss flag.
 */
export function upsertProcedureBadRequestOnly<
  TInput extends z.ZodType,
  TShape extends z.ZodRawShape,
>(
  inputSchema: TInput,
  entitySchema: z.ZodObject<TShape>,
): UpsertProcedure<
  TInput,
  TShape,
  MergedErrorMap<Empty, typeof badRequestOnlyErrors>
> {
  return oc
    .input(inputSchema)
    .errors(badRequestOnlyErrors)
    .output(entitySchema.extend(createdShape));
}
