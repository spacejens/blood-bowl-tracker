/**
 * Matches a TP tournament id that names a page: a slug of one path segment.
 * TP slugs are never all digits, so the numeric tournament id is not one.
 */
export const TP_TOURNAMENT_SLUG = /^(?!\d+$)[^\/]+$/v;
