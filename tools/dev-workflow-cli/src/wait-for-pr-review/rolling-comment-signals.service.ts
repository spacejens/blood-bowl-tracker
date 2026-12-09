import { createHash } from 'node:crypto';

import { Injectable } from '@nestjs/common';
import { z } from 'zod';

import { ProsePhraseService } from './prose-phrase.service';
import {
  NO_ACTIONABLE_COMMENTS_PHRASES,
  RATE_LIMIT_PHRASES,
} from './wait-for-pr-review-filters.service';
import {
  CompletionCandidate,
  completionCandidateSchema,
  CompletionReview,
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
  /** A rate-limit id the caller already surfaced (`--exclude-comment-id`). */
  readonly excludeCommentId: string | undefined;
}

/**
 * What one rolling-comment poll found. At most one field is ever set: a
 * rate-limit edit outranks a completion (mirroring `poll()`'s existing
 * hierarchy, where a top-level rate-limit comment already outranks the
 * completion check).
 */
export interface RollingCommentOutcome {
  readonly review?: CompletionReview;
  readonly rateLimitComment?: CodeRabbitComment;
}

/**
 * Turns one rolling-comment jq result into at most one signal. Pure: no I/O,
 * no state; `WaitForPrReviewService` makes the `gh` call and hands the parsed
 * object here.
 */
@Injectable()
export class RollingCommentSignalsService {
  constructor(private readonly prose: ProsePhraseService) {}

  /** A rate-limit edit outranks a completion; `undefined` when neither qualifies. */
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
    return review === undefined ? undefined : { review };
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
