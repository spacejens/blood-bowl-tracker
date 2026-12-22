import type { TpMatch, TpRoster } from '@blood-bowl-tracker/parse-tp';

/** One fetched roster: parsed, and exactly as TP's API returned it. */
export interface TpFetchedRoster {
  roster: TpRoster;
  /**
   * The raw response, which a consumer scans for data the parse drops (the
   * skill master names a roster embeds).
   */
  content: unknown;
}

/**
 * The roster and match pages one live import run has already fetched from
 * TP, so the run visits each page once even though it imports a roster again
 * for every match its team played, and a match import's backfill reaches
 * the triggering match again. Created fresh at the entry of a live
 * competition or match import and dropped when that import ends, so a later
 * import always fetches fresh data, even through a shared TP session. Only a
 * page that was fetched and parsed successfully is kept, and a match
 * only once it has a recorded result, since TP may record one during the run.
 */
export class TpFetchNotes {
  /** Fetched rosters, by TP roster id. */
  readonly rosters = new Map<string, TpFetchedRoster>();
  /** Fetched matches, by TP match id. */
  readonly matches = new Map<string, TpMatch>();
}
