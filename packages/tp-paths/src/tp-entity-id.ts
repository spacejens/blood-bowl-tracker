/**
 * The source of a regex matching one TP id in its newer shape: a lower-case
 * hyphenated UUID, as TP's frontend URLs show it.
 */
export const TP_UUID =
  '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

/**
 * The source of a regex matching one TP roster or match id as TP's
 * frontend URLs show it: a positive integer without leading zeros (older
 * data) or a lower-case hyphenated UUID (newer data).
 */
export const TP_ENTITY_ID = `[1-9]\\d*|${TP_UUID}`;
