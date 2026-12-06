import { z } from 'zod';

/**
 * The two canonical spellings of a TP id: a positive decimal integer without
 * leading zeros, or a lower-case hyphenated UUID.
 */
const TP_ID_PATTERN =
  /^(?:[1-9]\d*|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;

/**
 * A TP roster (team) or match id. TP issues these as positive integers in
 * older data and as UUIDs in newer data; both travel as strings, a numeric
 * id as its plain decimal form, so one id has exactly one spelling and an
 * external id stored from either format keeps resolving. Any other spelling
 * is rejected.
 */
export const TpIdSchema = z.string().regex(TP_ID_PATTERN);

export type TpId = z.infer<typeof TpIdSchema>;
