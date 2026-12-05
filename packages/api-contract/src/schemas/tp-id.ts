import { z } from 'zod';

/**
 * A TP roster (team) or match id. TP issues these as positive integers in
 * older data and as UUIDs in newer data; both travel as strings, a numeric
 * id as its plain decimal form, so one id has exactly one spelling and an
 * external id stored from either format keeps resolving.
 */
export const TpIdSchema = z.string().min(1);

export type TpId = z.infer<typeof TpIdSchema>;
