import { z } from 'zod';

/** A positive decimal number without leading zeros, or a hyphenated UUID. */
const TP_ID_STRING =
  /^(?:[1-9]\d*|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/iu;

/** As `TP_ID_STRING`, or a UUID as 32 bare hex digits. */
const TP_EVENT_ROSTER_ID_STRING =
  /^(?:[1-9]\d*|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-f]{32})$/iu;

/**
 * A TP roster or match id as a TP JSON body gives it: a number in older
 * data, a string in newer data, either a positive decimal number without
 * leading zeros or a hyphenated UUID (hex digits in either case). Parsers
 * pass it through TpIdShapeService.normalize to get the one string
 * spelling. A UUID as 32 bare hex digits is rejected: only match events
 * spell one that way (see `TpEventRosterIdSchema`), and a team id kept in
 * that spelling would never match the hyphenated one its events get.
 */
export const TpRawIdSchema = z.union([
  z.number().int().positive(),
  z.string().regex(TP_ID_STRING),
]);

/**
 * A match event's roster id (`rosterId`, `turnRosterId`): as
 * `TpRawIdSchema`, or a UUID as 32 bare hex digits, how match events give
 * one. Event decoders pass it through
 * TpIdShapeService.normalizeEventRosterId, which hyphenates the bare form.
 */
export const TpEventRosterIdSchema = z.union([
  z.number().int().positive(),
  z.string().regex(TP_EVENT_ROSTER_ID_STRING),
]);
