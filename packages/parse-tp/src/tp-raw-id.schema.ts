import { z } from 'zod';

/**
 * A TP roster or match id as a TP JSON body gives it: a number in older
 * data, a string (UUID) in newer data. Parsers pass it through
 * TpIdShapeService.normalize to get the one string spelling.
 */
export const TpRawIdSchema = z.union([
  z.number().int().positive(),
  z.string().min(1),
]);
