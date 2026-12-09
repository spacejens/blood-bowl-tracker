import { createHash } from 'node:crypto';

import { Injectable } from '@nestjs/common';
import { z } from 'zod';

import { ProsePhraseService } from './prose-phrase.service';
import {
  NO_ACTIONABLE_COMMENTS_PHRASES,
  RATE_LIMIT_PHRASES,
  REVIEW_SKIPPED_PHRASES,
} from './wait-for-pr-review-filters.service';
import {
  CompletionCandidate,
  completionCandidateSchema,
  CompletionReview,
  headCommitsSchema,
  SectionCandidate,
  sectionCandidateSchema,
} from './wait-for-pr-review-schemas';
import { CodeRabbitComment } from './wait-for-pr-review-types';

/** Mirrors `RATE_LIMIT_PHRASES` for the stricter TypeScript re-check. */
const RATE_LIMIT_PHRASE_REGEX = new RegExp(RATE_LIMIT_PHRASES, 'i');
/** Mirrors `NO_ACTIONABLE_COMMENTS_PHRASES` for the stricter TypeScript re-check. */
const NO_ACTIONABLE_COMMENTS_PHRASE_REGEX = new RegExp(
  NO_ACTIONABLE_COMMENTS_PHRASES,
  'i',
);
/** Mirrors `REVIEW_SKIPPED_PHRASES` for the stricter TypeScript re-check. */
const REVIEW_SKIPPED_PHRASE_REGEX = new RegExp(REVIEW_SKIPPED_PHRASES, 'i');
/**
 * How much of the section's SHA-1 digest goes into its composite id. Not a
 * security boundary — this only has to distinguish one rendering of the
 * warning block from another, so a short prefix keeps the id readable in the
 * `--exclude-comment-id` value callers round-trip.
 */
const SECTION_FINGERPRINT_LENGTH = 12;

/** What the rolling-comment decisions need besides the jq output itself. */
export interface RollingSignalContext {
  /** The PR's current head commit; `undefined` when the reviews call could not report it. */
  readonly headRefOid: string | undefined;
  /**
   * When the head commit was committed; `undefined` when the reviews call
   * could not report it. The review-skipped block must be at least this fresh.
   */
  readonly headCommittedDate: string | undefined;
  /** A rate-limit or review-skipped id the caller already surfaced (`--exclude-comment-id`). */
  readonly excludeCommentId: string | undefined;
}

/**
 * What one rolling-comment poll found. At most one field is ever set: a
 * rate-limit edit outranks a completion (mirroring `poll()`'s existing
 * hierarchy, where a top-level rate-limit comment already outranks the
 * completion check), which outranks a review-skipped block.
 */
export interface RollingCommentOutcome {
  readonly review?: CompletionReview;
  readonly rateLimitComment?: CodeRabbitComment;
  readonly reviewSkippedComment?: CodeRabbitComment;
}

/**
 * Turns one rolling-comment jq result into at most one signal (a rate-limit
 * edit, a completion, or a review-skipped block). Pure: no I/O,
 * no state; `WaitForPrReviewService` makes the `gh` call and hands the parsed
 * object here.
 */
@Injectable()
export class RollingCommentSignalsService {
  constructor(private readonly prose: ProsePhraseService) {}

  /** Rate-limit edit, then completion, then review-skipped; `undefined` when none qualifies. */
  outcome(
    parsed: Record<string, unknown>,
    context: RollingSignalContext,
  ): RollingCommentOutcome | undefined {
    const rateLimitComment = this.rateLimitEditComment(
      this.parseSectionCandidate(parsed.rateLimitEdit),
      context.excludeCommentId,
    );
    if (rateLimitComment !== undefined) {
      return { rateLimitComment };
    }
    const review = this.completionReview(parsed.completion, context.headRefOid);
    if (review !== undefined) {
      return { review };
    }
    const reviewSkippedComment = this.reviewSkippedComment(
      this.parseSectionCandidate(parsed.reviewSkippedEdit),
      context.headCommittedDate,
      context.excludeCommentId,
    );
    return reviewSkippedComment === undefined
      ? undefined
      : { reviewSkippedComment };
  }

  /**
   * The committed date of the commit whose oid is the PR's head, out of the
   * reviews call's `commits` projection. `undefined` (so the review-skipped
   * guard fails closed) for an unknown head, a malformed list, or a list
   * without the head (for example one `gh` truncated on a very long PR).
   */
  headCommittedDate(
    commits: unknown,
    headRefOid: string | undefined,
  ): string | undefined {
    if (headRefOid === undefined) {
      return undefined;
    }
    return this.validate(headCommitsSchema, commits)?.find(
      (commit) => commit.oid === headRefOid,
    )?.committedDate;
  }

  /**
   * A skip-review block kept only if it really says "no reviewable changes"
   * in prose (other skip reasons, such as a draft PR, must not end the wait)
   * and the comment was edited at or after the head commit was committed.
   * The block stays in the comment until CodeRabbit's next edit, so without
   * that guard a block left from the previous push would end the next wait
   * at once. Same content-fingerprint id as a rate-limit edit, so a caller
   * that already acted on a skip suppresses it with `--exclude-comment-id`
   * rather than being handed the same block again.
   */
  private reviewSkippedComment(
    candidate: SectionCandidate | undefined,
    headCommittedDate: string | undefined,
    excludeCommentId: string | undefined,
  ): CodeRabbitComment | undefined {
    if (
      candidate === undefined ||
      !this.prose.hasProsePhrase(
        candidate.section,
        REVIEW_SKIPPED_PHRASE_REGEX,
      ) ||
      !this.editedSinceHeadCommit(candidate.submittedAt, headCommittedDate)
    ) {
      return undefined;
    }
    const id = this.sectionId(candidate);
    return id === excludeCommentId
      ? undefined
      : { id, body: candidate.section, submittedAt: candidate.submittedAt };
  }

  /** Inclusive, and fail-closed for an unknown or unparseable date. */
  private editedSinceHeadCommit(
    updatedAt: string,
    headCommittedDate: string | undefined,
  ): boolean {
    if (headCommittedDate === undefined) {
      return false;
    }
    const updated = Date.parse(updatedAt);
    const committed = Date.parse(headCommittedDate);
    return (
      !Number.isNaN(updated) && !Number.isNaN(committed) && updated >= committed
    );
  }

  /**
   * A rate-limit edit, kept only if its section really says so in prose (jq's
   * phrase test is a coarse first pass — see `ProsePhraseService.hasProsePhrase`)
   * and it is not the signal the caller already surfaced.
   *
   * The composite id hashes the section's own *content*, not its `updated_at`:
   * GitHub reports one `updated_at` for the whole rolling comment, so an
   * unrelated later edit advances it while a stale rate-limit block sits
   * unchanged underneath, and an `updated_at`-based id would read that as a
   * brand new rate limit forever.
   *
   * The accepted cost is that a byte-identical repeat block hashes the same,
   * so `excludeCommentId` suppresses it and the caller runs out its timeout
   * instead of getting a second report. A false timeout is the better side of
   * that trade against a stale block read as fresh forever.
   */
  private rateLimitEditComment(
    candidate: SectionCandidate | undefined,
    excludeCommentId: string | undefined,
  ): CodeRabbitComment | undefined {
    if (
      candidate === undefined ||
      !this.prose.hasProsePhrase(candidate.section, RATE_LIMIT_PHRASE_REGEX)
    ) {
      return undefined;
    }
    const id = this.sectionId(candidate);
    return id === excludeCommentId
      ? undefined
      : { id, body: candidate.section, submittedAt: candidate.submittedAt };
  }

  /**
   * The completion half's candidate, kept only if its status block or its
   * `recent_review` section really says "nothing to report" in prose, and the
   * section covers the PR's current head commit (see `coversHeadCommit`).
   * Shaped like a formal review so it needs no new result field; its
   * `commit.oid` is the head `coversHeadCommit` accepted.
   */
  private completionReview(
    value: unknown,
    headRefOid: string | undefined,
  ): CompletionReview | undefined {
    const candidate = this.parseCompletionCandidate(value);
    if (
      candidate === undefined ||
      ![candidate.status, candidate.section].some((text) =>
        this.prose.hasProsePhrase(text, NO_ACTIONABLE_COMMENTS_PHRASE_REGEX),
      ) ||
      !this.coversHeadCommit(candidate, headRefOid)
    ) {
      return undefined;
    }
    return {
      id: candidate.id,
      submittedAt: candidate.submittedAt,
      author: { login: candidate.author.login },
      commit: { oid: headRefOid },
    };
  }

  /**
   * Validates every field either half of the rolling-comment filter is
   * supposed to have produced. A filter that ever emits something unexpected
   * — or a `null` half, which is what `[] | first` yields for no match — must
   * read as "no match" rather than as a half-built signal.
   */
  private parseSectionCandidate(value: unknown): SectionCandidate | undefined {
    return this.validate(sectionCandidateSchema, value);
  }

  /** The same validation plus the author the synthesized review needs. */
  private parseCompletionCandidate(
    value: unknown,
  ): CompletionCandidate | undefined {
    return this.validate(completionCandidateSchema, value);
  }

  /**
   * GitHub gives one `updated_at` for CodeRabbit's whole rolling walkthrough
   * comment. If CodeRabbit edits *any* part of it — e.g. refreshing the
   * walkthrough/commits list while a new review pass is still running —
   * `updated_at` advances even though the `recent_review` section still
   * describes the *previous*, already-stale pass. Without this check, that
   * edit could be misread as a fresh "nothing to report" signal for commits
   * CodeRabbit has not actually reviewed yet.
   *
   * Real CodeRabbit output states the reviewed commit range in prose
   * ("Reviewing files that changed from the base of the PR and between
   * `<base>` and `<head>`"), but that wording is not guaranteed stable.
   * Requiring the PR's full 40-char head SHA to appear verbatim in the
   * section is a much more robust freshness signal than parsing that
   * sentence's structure. An unknown `headRefOid` (the reviews call could
   * not report it) fails closed rather than trust an unverifiable candidate.
   * A type predicate, so a caller that passed the check holds the validated
   * head as a `string`.
   */
  private coversHeadCommit(
    candidate: CompletionCandidate,
    headRefOid: string | undefined,
  ): headRefOid is string {
    return headRefOid !== undefined && candidate.section.includes(headRefOid);
  }

  /** `<commentId>@<first 12 hex of the section's SHA-1>`; see `rateLimitEditComment` for why content, not `updated_at`. */
  private sectionId(candidate: SectionCandidate): string {
    const fingerprint = createHash('sha1')
      .update(candidate.section)
      .digest('hex')
      .slice(0, SECTION_FINGERPRINT_LENGTH);
    return `${candidate.id}@${fingerprint}`;
  }

  /** Fail-closed shape check, as `WaitForPrReviewService.validate`. */
  private validate<T>(schema: z.ZodType<T>, value: unknown): T | undefined {
    const result = schema.safeParse(value);
    return result.success ? result.data : undefined;
  }
}
