import { isoDateSchema } from '@blood-bowl-tracker/api-contract';
import { z } from 'zod';

const NOT_A_NON_EMPTY_STRING = 'must be a non-empty string.';

/** An ISO date field that may be omitted entirely. */
export const optionalIsoDateSchema = isoDateSchema(
  'must be an ISO date (YYYY-MM-DD) when present.',
).optional();

/**
 * A required, non-empty string. Used for bare scalar settings such as
 * `dataDir`, where the calling service supplies its own error text.
 */
export const nonEmptyStringSchema = z.string().min(1);

/**
 * A string carrying at least one non-whitespace character, keeping the
 * original (untrimmed) value. Used for named config fields — era names, team
 * codes, match ids — where a blank-looking value is a mistake, and the
 * message tail is the one ConfigErrorMessageService renders after the field's
 * location. Distinct from `nonEmptyStringSchema`, which only rejects the
 * empty string and carries no message of its own.
 */
export const nonBlankStringSchema = z
  .string({ error: NOT_A_NON_EMPTY_STRING })
  .refine((value) => value.trim() !== '', NOT_A_NON_EMPTY_STRING);

/**
 * A config group — a top-level JSON5 object, or one nested inside it. Never
 * fails: anything that is not an object (including a missing key) becomes an
 * empty group, so the reading service still throws its own friendly
 * per-field error rather than a schema error.
 */
export const configGroupSchema = z.looseObject({}).catch(() => ({}));

/**
 * The `connection` group shared by import-bbl, import-tp and import-manual.
 * Deliberately lenient: parsing fails only when `connection` is not an
 * object, so each config service keeps throwing its own distinct
 * "connection is not set" and "connection.apiToken is not set" messages.
 * A present-but-unusable field becomes `undefined`, equivalent to a
 * `typeof value === 'string' && value !== ''` check on the raw value. Unknown
 * keys are preserved so a config may carry settings this schema does not
 * name.
 */
export const connectionConfigSchema = z.looseObject({
  apiBaseUrl: z.string().min(1).optional().catch(undefined),
  apiToken: z.string().min(1).optional().catch(undefined),
});

export type ConnectionConfig = z.infer<typeof connectionConfigSchema>;
