import { z } from 'zod';

/**
 * A TP id string: a positive decimal number without leading zeros, a
 * hyphenated UUID, or a UUID as 32 bare hex digits (how match events give
 * one). Hex digits may be either case; TpIdShapeService lower-cases them.
 */
const TP_ID_STRING =
  /^(?:[1-9]\d*|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-f]{32})$/iu;

/**
 * A TP roster or match id as a TP JSON body gives it: a number in older
 * data, a string (UUID) in newer data. Parsers pass it through
 * TpIdShapeService.normalize to get the one string spelling.
 */
export const TpRawIdSchema = z.union([
  z.number().int().positive(),
  z.string().regex(TP_ID_STRING),
]);
