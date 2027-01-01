/** The league an era or competition belongs to, and its own dates (YYYY-MM-DD). */
export interface LeagueAndDates {
  leagueName: string;
  /** Null for a competition that has not started. */
  startDate: string | null;
  /** Null without a known end: ongoing, if it has started. */
  endDate: string | null;
}
