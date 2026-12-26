import type { Match } from '@blood-bowl-tracker/db';
import type {
  ReviewSource as HarnessReviewSource,
  Sampled,
} from '@blood-bowl-tracker/review-harness';

export type {
  ReviewGap,
  ReviewSource,
  ReviewStratum,
} from '@blood-bowl-tracker/review-harness';
export { REVIEW_SOURCES } from '@blood-bowl-tracker/review-harness';

/** A database match resolved for review, with the source it came from. */
export interface ReviewMatch {
  source: HarnessReviewSource;
  /** `game_data.matches.id`. */
  matchId: number;
  /** The source's own match id, from `matches_external_ids.external_id`. */
  externalId: string;
  /** `game_data.matches.name`, e.g. "Round 3". */
  matchName: string;
  /** `game_data.competitions.name` the match belongs to. */
  competitionName: string;
  playedAt: Date;
  /**
   * `game_data.matches.category`, e.g. 'cup_final'. Always rendered in the
   * report heading, including for 'normal' — confirming that a routine match
   * really was imported as routine is exactly the kind of check this review
   * tool exists for.
   */
  category: Match['category'];
  /**
   * The match's other external id, if it has one: the partner id of a BBL
   * match merged from two original two-team source rows, or a TP match's
   * older numeric id beside its UUID. Set by every stratifier that groups by
   * match (they all collect every external id the match has, not just the
   * primary), and by `MatchLookupService.findByExternalIds` (which does the
   * same for a match reached only via `overrides`), so the raw-source panel
   * has every id regardless of how the match was picked.
   * `MatchSamplerService.merge()` additionally backfills it from whichever
   * result carries it, for a match picked by more than one path.
   */
  secondaryExternalId: string | undefined;
}

/**
 * A `ReviewMatch` plus the human-readable reasons it was picked — stratum
 * labels and/or `'override'`; never empty.
 */
export type SampledMatch = Sampled<ReviewMatch>;
