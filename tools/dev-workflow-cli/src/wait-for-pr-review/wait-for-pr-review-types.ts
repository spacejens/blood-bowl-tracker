import type { RetriggerReport } from './wait-for-pr-review-retrigger';

// The public shapes of one `wait-for-pr-review` run: what it is asked
// (`WaitForPrReviewOptions`) and what it prints (`WaitForPrReviewResult`).
// Kept apart from `WaitForPrReviewService` so the service file stays within
// the repo's 500-line ceiling, and so collaborators such as
// `ThreadReplyService` can use these types without importing the service.

/** One wait's inputs. `WaitForPrReviewService` supplies the default timeout and poll gap. */
export interface WaitForPrReviewOptions {
  readonly prNumber: string;
  /** The PR author's own login — their own reviews never qualify. */
  readonly developerLogin: string;
  /**
   * Reviews submitted at or after this instant qualify. Inclusive (`>=`),
   * not strict: `sinceEpochSeconds` has only second precision, so a strict
   * `>` would silently exclude a distinct review submitted in the same
   * second as the watermark it was derived from. `excludeReviewId` is what
   * actually prevents re-matching the review the watermark came from —
   * this bound alone cannot tell same-second reviews apart.
   */
  readonly sinceEpochSeconds: number;
  /** The review this wait's own watermark was derived from, if any — excluded even when it falls at or after `sinceEpochSeconds`. */
  readonly excludeReviewId?: string;
  /** A rate-limit or review-skipped comment already surfaced to the caller — excluded so a re-run does not re-match it forever. */
  readonly excludeCommentId?: string;
  /**
   * A comment-update-failure comment already surfaced to the caller —
   * excluded so a re-run does not re-match it forever. Deliberately a
   * separate id from `excludeCommentId`: the two comment kinds are
   * independent GitHub comments with independent ids, and a caller retrying
   * after one kind must not suppress detection of the other.
   */
  readonly excludeCommentUpdateFailureId?: string;
  /**
   * A thread reply already surfaced to the caller (`threadReplyComment.id`),
   * excluded so a reply that is still its thread's last comment (for example
   * because posting the answer to it failed) is not reported again. The
   * same-second tie-break `excludeCommentId` provides for comments.
   */
  readonly excludeThreadReplyId?: string;
  /**
   * Look for thread replies only: no review, rate-limit,
   * comment-update-failure, rolling-comment or star-gate check, and so never
   * a trigger. `implement` uses it as the short settle check before its
   * review loop exits. The args parser rejects it together with
   * `triggerAfterEpochSeconds`.
   */
  readonly threadRepliesOnly?: boolean;
  readonly timeoutMs?: number;
  readonly intervalMs?: number;
  /**
   * When set, one review is requested on the first poll at or after this
   * instant — a `@coderabbitai review` comment, or a pushed merge of `main`
   * with `triggerMergeMain` — and polling then continues to the deadline. The
   * caller is responsible for passing a `timeoutMs` large enough to cover both
   * the wait until this instant and a normal review window after it — this
   * service only acts once the clock crosses the epoch, it never extends its
   * own deadline for it.
   */
  readonly triggerAfterEpochSeconds?: number;
  /**
   * Makes the `triggerAfterEpochSeconds` trigger merge `origin/main` into the
   * current branch and push, instead of posting the review comment — the push
   * asks for the review by itself. Falls back to the comment when the merge
   * brings in nothing new or a git step fails, except a merge that conflicts:
   * that posts no comment and ends the wait at once with `mergeConflict`,
   * since only resolving the conflict brings the branch up to date. Has no effect on the
   * star-gate trigger, and none without `triggerAfterEpochSeconds`.
   */
  readonly triggerMergeMain?: boolean;
}

/**
 * A CodeRabbit comment standing in for a review — a rate-limit warning
 * (posted as its own new comment, or edited into the rolling walkthrough
 * comment), its "couldn't update its existing comment" failure notice, or a
 * skip-review block edited into the rolling walkthrough comment.
 * The shape is comment-kind-agnostic, so every kind reuses it.
 */
export interface CodeRabbitComment {
  readonly id: string;
  /**
   * The whole comment body for a new top-level comment, or the extracted
   * bounded section for a rate-limit or skip-review edit to the rolling
   * comment.
   */
  readonly body: string;
  /**
   * The comment's `createdAt` for a new top-level comment, or the rolling
   * comment's `updated_at` for an edit — renamed for symmetry with
   * a review's `submittedAt` either way, and what `RateLimitWaitTimeService.availableAt` anchors
   * its computed wait to.
   */
  readonly submittedAt: string;
}

/**
 * A reply inside an existing, unresolved inline review thread, such as
 * CodeRabbit answering Claude's reply to say a finding is still not
 * addressed. GitHub does not model it as a review, so a review wait would
 * never see it.
 */
export interface ThreadReplyComment {
  /** The comment's GraphQL node id; round-tripped as `--exclude-thread-reply-id`. */
  readonly id: string;
  readonly body: string;
  /** The comment's `createdAt`, named like a review's `submittedAt`. */
  readonly submittedAt: string;
  /** The comment's permalink. */
  readonly url: string;
  /** The file the thread is attached to. */
  readonly path: string;
}

export interface WaitForPrReviewResult {
  readonly found: boolean;
  /** The first qualifying review; present only when `found` is true. */
  readonly review?: unknown;
  /** Present (and true) only when the wait ended on its timeout. */
  readonly timedOut?: boolean;
  /**
   * Present (and true) only on a timeout where the thread-reply check was
   * active and its most recent lookup failed (or no lookup ever succeeded),
   * so thread replies were never reliably inspected: the timeout is not
   * proof that no reply is pending.
   */
  readonly threadReplyCheckFailed?: boolean;
  /** True only when a qualifying CodeRabbit rate-limit comment was found instead of a review. */
  readonly rateLimited?: boolean;
  /** Present only when `rateLimited` is true. */
  readonly rateLimitComment?: CodeRabbitComment;
  /**
   * Best-effort epoch parsed from the comment body when it states a relative
   * duration ("available again in 45 minutes", "retry in 2 hours"). Absent
   * when no duration could be parsed — the caller is expected to fall back to
   * a default wait.
   */
  readonly availableAtEpochSeconds?: number;
  /** True only when a qualifying CodeRabbit "couldn't update its existing comment" failure was found instead of a review. */
  readonly commentUpdateFailed?: boolean;
  /** Present only when `commentUpdateFailed` is true. */
  readonly commentUpdateFailedComment?: CodeRabbitComment;
  /**
   * True only when CodeRabbit's rolling walkthrough comment says it skipped
   * the pass because the push held no reviewable changes, edited at or after
   * the PR's current head commit was committed.
   */
  readonly reviewSkipped?: boolean;
  /**
   * Present only when `reviewSkipped` is true: `id` is
   * `<commentId>@<content fingerprint>`, `body` the extracted skip-review
   * block, `submittedAt` the rolling comment's `updated_at`.
   */
  readonly reviewSkippedComment?: CodeRabbitComment;
  /** True only when a pending reply inside an existing review thread was found instead of a review. */
  readonly threadReply?: boolean;
  /** Present only when `threadReply` is true. */
  readonly threadReplyComment?: ThreadReplyComment;
  /**
   * True only when the `triggerMergeMain` retrigger's merge of `main`
   * conflicted. The merge was aborted, no review comment was posted, and the
   * wait ended at once instead of polling on, so the caller can resolve the
   * conflict and push. `retrigger` then reports `none` with the merge's
   * `mergeFailure`.
   */
  readonly mergeConflict?: boolean;
  /**
   * Present only when `triggerMergeMain` was set and the caller-requested
   * trigger fired — on any of the outcomes above.
   */
  readonly retrigger?: RetriggerReport;
}

/** Whether the thread-reply check applies and has succeeded since it last failed. */
export interface ReplyCheckState {
  active: boolean;
  verified: boolean;
}

/** How long before the deadline a replies-only wait runs its last lookup. */
export const FINAL_LOOKUP_MARGIN_MS = 5000;
