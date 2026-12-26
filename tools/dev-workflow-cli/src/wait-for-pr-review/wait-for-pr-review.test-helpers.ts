import type { ProcessResult } from '@blood-bowl-tracker/dev-workflow-shared';
import { ProcessRunnerService } from '@blood-bowl-tracker/dev-workflow-shared';
import { Test } from '@nestjs/testing';
import { afterEach, beforeEach, vi } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { ProsePhraseService } from './prose-phrase.service';
import { PullRequestReviewCommentsService } from './pull-request-review-comments.service';
import { RateLimitWaitTimeService } from './rate-limit-wait-time.service';
import { ReplyWindowService } from './reply-window.service';
import { ReviewRetriggerMergeService } from './review-retrigger-merge.service';
import { RollingCommentSignalsService } from './rolling-comment-signals.service';
import { ThreadReplyService } from './thread-reply.service';
import { WaitForPrReviewService } from './wait-for-pr-review.service';
import { WaitForPrReviewFiltersService } from './wait-for-pr-review-filters.service';
import { WaitForPrReviewResultsService } from './wait-for-pr-review-results.service';
import type { WaitForPrReviewResult } from './wait-for-pr-review-types';

export const REVIEW = {
  id: 'PRR_review1',
  author: { login: 'coderabbitai' },
  state: 'COMMENTED',
  /**
   * Non-empty on purpose: a review with a body short-circuits the
   * inline-comment verification entirely, which is the common path most
   * tests in this directory exercise.
   */
  body: 'Actionable comments posted: 2',
  submittedAt: '2026-08-11T10:00:00Z',
};

/**
 * A formally submitted review from a non-author with an empty body,
 * produced while CodeRabbit was actually rate-limited and never ran a real
 * pass.
 */
export const EMPTY_BODY_REVIEW = {
  id: 'PRR_empty1',
  author: { login: 'coderabbitai' },
  state: 'COMMENTED',
  body: '',
  submittedAt: '2026-08-11T10:00:00Z',
};

export const RATE_LIMIT_COMMENT = {
  id: 'IC_comment1',
  body: '> [!WARNING]\n> Rate limit exceeded.',
  submittedAt: '2026-08-11T10:00:00Z',
};

/**
 * `RateLimitWaitTimeService.availableAt` anchors to the rate-limit comment's own `submittedAt`,
 * not `Date.now()` — a stale/re-matched comment should not get a
 * freshly-computed wait. Every parsed-wait-time test expects its result
 * relative to this fixed instant, not to whatever "now" is when the test
 * happens to run.
 */
export const RATE_LIMIT_COMMENT_EPOCH_SECONDS = Math.floor(
  new Date(RATE_LIMIT_COMMENT.submittedAt).getTime() / 1000,
);

/**
 * CodeRabbit's own wording for the third non-review outcome, observed in
 * practice: it failed to persist an edit to its rolling walkthrough comment
 * and posted this separate top-level comment instead.
 */
export const COMMENT_UPDATE_FAILED_COMMENT = {
  id: 'IC_update1',
  body:
    "CodeRabbit couldn't update its existing comment. The review summary " +
    'may be out of date. Error details: putComment timed out.',
  submittedAt: '2026-08-11T10:05:00Z',
};

/**
 * CodeRabbit's own wording for the fourth non-review outcome, observed in
 * practice: automatic reviews are disabled repo-wide because it has fewer
 * stars than CodeRabbit's own free-tier threshold.
 */
export const STAR_GATE_COMMENT = {
  id: 'IC_stargate1',
  body:
    'This repository does not receive automatic reviews because it has ' +
    'fewer than 10 stars.',
  submittedAt: '2026-08-11T10:00:00Z',
};

/**
 * The PR's current head commit, as `gh pr view --json headRefOid` would
 * report it. A real second SHA from the "Reviewing files that changed...
 * between X and Y" sentence, observed in practice.
 */
export const HEAD_REF_OID = 'cd43d0404e4675811bc8242811f787ed19fa7e41';

/** When `HEAD_REF_OID` was committed, as `gh pr view --json commits` reports it. */
export const HEAD_COMMITTED_DATE = '2026-08-16T09:00:00Z';

/**
 * The reviews call's `commits` projection. The head is deliberately in the
 * middle and the other two carry earlier dates, so only a lookup by oid
 * yields 09:00: picking the first or last entry would wrongly accept a skip
 * block edited at `STALE_SKIPPED_AT`.
 */
export const PR_COMMITS = [
  {
    oid: 'e44832555c4036093c6dcb7c9ad9da576c8f6adc',
    committedDate: '2026-08-16T08:00:00Z',
  },
  { oid: HEAD_REF_OID, committedDate: HEAD_COMMITTED_DATE },
  {
    oid: '0123456789abcdef0123456789abcdef01234567',
    committedDate: '2026-08-16T08:30:00Z',
  },
];

/** Before `HEAD_COMMITTED_DATE`, after both other commits in `PR_COMMITS`. */
export const STALE_SKIPPED_AT = '2026-08-16T08:55:00Z';

/** A `gh pr view` invocation that found nothing but reports the head and its commits. */
export function prViewWithHeadCommit(
  overrides: Record<string, unknown> = {},
): ProcessResult {
  return {
    exitCode: 0,
    stdout: `${JSON.stringify({
      review: null,
      rateLimitComment: null,
      commentUpdateFailedComment: null,
      starGateComment: null,
      headRefOid: HEAD_REF_OID,
      commits: PR_COMMITS,
      ...overrides,
    })}\n`,
    stderr: '',
  };
}

/**
 * Locates the `--jq` program text within a `gh` call's args, by finding the
 * `--jq` flag rather than assuming a fixed positional index. Indexing
 * directly (e.g. `args[6]`) is brittle: an inserted `gh` flag elsewhere would
 * silently shift that index and the assertion would then read the wrong
 * string without failing loudly.
 */
export function jqProgramOf(args: readonly string[]): string {
  const index = args.indexOf('--jq');
  const program = index === -1 ? undefined : args[index + 1];
  if (program === undefined) {
    throw new Error(`No --jq program in args: ${JSON.stringify(args)}`);
  }
  return program;
}

/**
 * Pulls just the `rateLimitComment: (...)` sub-expression out of the whole
 * `reviewsCall()` jq program. `reviewsCall` concatenates four
 * `{key: (subFilter), ...}` clauses into one string, so the sub-filter's own
 * closing paren is the one immediately before the next clause's key
 * (`commentUpdateFailedComment: (`) — this mirrors that construction rather
 * than trying to balance parens generically. Extracting the sub-filter lets
 * assertions target this filter specifically, instead of the whole program
 * where a substring shared with another filter could make an assertion pass
 * even if this filter itself lacked it.
 */
export function extractRateLimitFilter(program: string): string {
  const startMarker = 'rateLimitComment: (';
  const endMarker = '), commentUpdateFailedComment: (';
  const start = program.indexOf(startMarker) + startMarker.length;
  const end = program.indexOf(endMarker, start);
  if (start < startMarker.length || end === -1) {
    throw new Error(
      `could not extract rateLimitComment sub-filter from: ${program}`,
    );
  }
  return program.slice(start, end);
}

/**
 * Same extraction as `extractRateLimitFilter`, for the
 * `commentUpdateFailedComment: (...)` clause instead — its own closing paren
 * is the one immediately before the next clause's key (`starGateComment: (`).
 */
export function extractCommentUpdateFailedFilter(program: string): string {
  const startMarker = 'commentUpdateFailedComment: (';
  const endMarker = '), starGateComment: (';
  const start = program.indexOf(startMarker) + startMarker.length;
  const end = program.indexOf(endMarker, start);
  if (start < startMarker.length || end === -1) {
    throw new Error(
      `could not extract commentUpdateFailedComment sub-filter from: ${program}`,
    );
  }
  return program.slice(start, end);
}

/**
 * Same extraction, for the `starGateComment: (...)` clause — its own closing
 * paren is the one immediately before the fixed literal suffix
 * `, headRefOid: .headRefOid, commits: ...`.
 */
export function extractStarGateFilter(program: string): string {
  const startMarker = 'starGateComment: (';
  const endMarker = '), headRefOid: .headRefOid, commits: ';
  const start = program.indexOf(startMarker) + startMarker.length;
  const end = program.indexOf(endMarker, start);
  if (start < startMarker.length || end === -1) {
    throw new Error(
      `could not extract starGateComment sub-filter from: ${program}`,
    );
  }
  return program.slice(start, end);
}

/** A `gh pr view` invocation whose review half matched the given review. */
export function foundReview(review: unknown): ProcessResult {
  return {
    exitCode: 0,
    stdout: `${JSON.stringify({
      review,
      rateLimitComment: null,
      commentUpdateFailedComment: null,
      headRefOid: HEAD_REF_OID,
    })}\n`,
    stderr: '',
  };
}

/** A `gh pr view` invocation whose only match is the empty artifact review. */
export const EMPTY_BODY_FOUND = foundReview(EMPTY_BODY_REVIEW);

/**
 * A `gh pr view` invocation that found nothing on the reviews-call side:
 * `review` and `rateLimitComment` are both null (a missing
 * `commentUpdateFailedComment` field is tolerated the same as an explicit
 * null). Only the reviews-call halves — the rolling-comment call is a
 * separate `gh api` invocation with its own `{completion, rateLimitEdit, reviewSkippedEdit}`
 * shape, built by `rollingResult`/`completionResult`/`rateLimitEditResult`
 * below.
 */
export const EMPTY = {
  exitCode: 0,
  stdout: `{"review":null,"rateLimitComment":null,"headRefOid":"${HEAD_REF_OID}"}\n`,
  stderr: '',
};
/** A `gh` invocation that found a qualifying review and no rate-limit comment. */
export const FOUND = {
  exitCode: 0,
  stdout: `${JSON.stringify({ review: REVIEW, rateLimitComment: null, headRefOid: HEAD_REF_OID }, null, 2)}\n`,
  stderr: '',
};
/** A `gh` invocation that found a rate-limit comment and no review. */
export const RATE_LIMITED = {
  exitCode: 0,
  stdout: `${JSON.stringify({ review: null, rateLimitComment: RATE_LIMIT_COMMENT, headRefOid: HEAD_REF_OID }, null, 2)}\n`,
  stderr: '',
};
/** A `gh` invocation that found a comment-update-failure comment and nothing else. */
export const COMMENT_UPDATE_FAILED = {
  exitCode: 0,
  stdout: `${JSON.stringify({ review: null, rateLimitComment: null, commentUpdateFailedComment: COMMENT_UPDATE_FAILED_COMMENT, headRefOid: HEAD_REF_OID }, null, 2)}\n`,
  stderr: '',
};
/** A `gh` invocation that found a star-gate comment and nothing else. */
export const STAR_GATED = {
  exitCode: 0,
  stdout: `${JSON.stringify({ review: null, rateLimitComment: null, commentUpdateFailedComment: null, starGateComment: STAR_GATE_COMMENT, headRefOid: HEAD_REF_OID }, null, 2)}\n`,
  stderr: '',
};

export const OPTIONS = {
  prNumber: '392',
  developerLogin: 'spacejens',
  sinceEpochSeconds: 1_760_000_000,
};

/**
 * The bounded `<!-- recent_review_start -->…<!-- recent_review_end -->` body
 * of CodeRabbit's rolling walkthrough comment, as jq extracts it — real text
 * observed in practice. Includes the "Reviewing files that changed... between
 * X and Y" sentence so the section covers the current head commit
 * (`HEAD_REF_OID`, the later of the two SHAs) — required by the head-commit
 * freshness cross-check.
 */
const COMPLETION_SECTION =
  '\n\nNo actionable comments were generated in the recent review. 🎉\n\n' +
  'Reviewing files that changed from the base of the PR and between ' +
  `\`e44832555c4036093c6dcb7c9ad9da576c8f6adc\` and \`${HEAD_REF_OID}\`.\n\n`;
/**
 * What the completion jq filter emits for a qualifying comment whose verdict
 * sits inside the `recent_review` section. `status` is the text jq captured
 * between `<!-- recent_review_status_start -->` and
 * `<!-- recent_review_status_end -->` — empty here, as jq reports a body
 * without that block.
 */
export const COMPLETION_CANDIDATE = {
  id: '5263781074@1786521319',
  submittedAt: '2026-08-12T07:55:19Z',
  author: { login: 'coderabbitai[bot]' },
  section: COMPLETION_SECTION,
  status: '',
};
/**
 * The review-shaped object the service synthesizes from it. Note the absent
 * `section`: the extracted walkthrough text is an implementation detail of
 * the phrase check and must never leak into the caller's result. `commit.oid`
 * is the head the section was validated against: `EMPTY`'s `headRefOid`,
 * which `COMPLETION_SECTION` names.
 */
export const COMPLETION_REVIEW = {
  id: '5263781074@1786521319',
  submittedAt: '2026-08-12T07:55:19Z',
  author: { login: 'coderabbitai[bot]' },
  commit: { oid: HEAD_REF_OID },
};

/**
 * The bounded rate-limit block CodeRabbit edits into its rolling walkthrough
 * comment, as jq extracts it between
 * `<!-- This is an auto-generated comment: rate limited by coderabbit.ai -->`
 * and its matching `<!-- end of ... -->` marker. A real CodeRabbit rolling
 * comment, abridged: every line is blockquoted, so the block contains no
 * blank line of its own.
 */
export const RATE_LIMIT_EDIT_SECTION =
  '\n\n> [!WARNING]\n> ## Review limit reached\n> \n' +
  "> `@spacejens`, you've reached your PR review limit, so we couldn't " +
  'start this review.\n> \n' +
  '> **Next review available in:** **30 minutes**\n> \n' +
  '> Enable usage-based reviews in Billing to review now.\n> \n';

/** What the rate-limit-edit half of the jq filter emits for that comment. */
export const RATE_LIMIT_EDIT_CANDIDATE = {
  id: '5304526638',
  submittedAt: '2026-08-15T22:38:27Z',
  section: RATE_LIMIT_EDIT_SECTION,
};

/**
 * The skip-review block CodeRabbit edits into its rolling walkthrough
 * comment when a push holds nothing it reviews, as jq extracts it between
 * the `skip review by coderabbit.ai` markers. Abridged real wording.
 */
export const REVIEW_SKIPPED_SECTION =
  '\n\n> [!NOTE]\n> ## Review skipped\n> \n' +
  '> Review was skipped as selected files did not have any reviewable changes.\n> \n';

/** What the review-skipped half of the jq filter emits; edited after the head commit. */
export const REVIEW_SKIPPED_CANDIDATE = {
  id: '5263781074',
  submittedAt: '2026-08-16T09:05:00Z',
  section: REVIEW_SKIPPED_SECTION,
};

/** `submittedAt` as epoch seconds — every parsed wait is relative to it. */
export const RATE_LIMIT_EDIT_EPOCH_SECONDS = Math.floor(
  new Date(RATE_LIMIT_EDIT_CANDIDATE.submittedAt).getTime() / 1000,
);

/** Everything a spec needs to drive one freshly-compiled service instance. */
export interface WaitForPrReviewHarness {
  readonly service: WaitForPrReviewService;
  readonly processRunner: MockProxy<ProcessRunnerService>;
  readonly reviewComments: MockProxy<PullRequestReviewCommentsService>;
  readonly retriggerMerge: MockProxy<ReviewRetriggerMergeService>;
  readonly threadReplies: MockProxy<ThreadReplyService>;
  readonly replyWindow: MockProxy<ReplyWindowService>;
}

/**
 * Compiles the service through `Test.createTestingModule` with its I/O
 * dependency mocked — the repo's standard service-spec shape, shared here so
 * every spec file builds the subject identically and freshly per test.
 *
 * `WaitForPrReviewFiltersService` is the deliberate exception CLAUDE.md
 * documents for a pure, dependency-free formatting service: it only assembles
 * jq program text, and these specs assert on that exact text, which mocking
 * would leave unasserted. `RateLimitWaitTimeService` is passed real too,
 * under CLAUDE.md's carve-out for a pure, dependency-free decision service
 * among otherwise-mocked collaborators: it only parses a wait time out of
 * comment text, and these specs assert on the epochs it yields.
 * `RollingCommentSignalsService` and the `ProsePhraseService` it uses are
 * passed real as a pure chain among otherwise-mocked collaborators
 * (CLAUDE.md): they only decide on jq output text, and these specs assert on
 * the results they yield.
 */
export async function createHarness(): Promise<WaitForPrReviewHarness> {
  const processRunner = mock<ProcessRunnerService>();
  const reviewComments = mock<PullRequestReviewCommentsService>();
  const retriggerMerge = mock<ReviewRetriggerMergeService>();
  const threadReplies = mock<ThreadReplyService>();
  threadReplies.pendingReply.mockResolvedValue({ status: 'none' });
  const replyWindow = mock<ReplyWindowService>();
  replyWindow.sleepMs.mockReturnValue(30_000);
  const moduleRef = await Test.createTestingModule({
    providers: [
      WaitForPrReviewService,
      WaitForPrReviewFiltersService,
      RateLimitWaitTimeService,
      WaitForPrReviewResultsService,
      ProsePhraseService,
      RollingCommentSignalsService,
      { provide: ReplyWindowService, useValue: replyWindow },
      { provide: ProcessRunnerService, useValue: processRunner },
      { provide: PullRequestReviewCommentsService, useValue: reviewComments },
      { provide: ReviewRetriggerMergeService, useValue: retriggerMerge },
      { provide: ThreadReplyService, useValue: threadReplies },
    ],
  }).compile();
  return {
    service: moduleRef.get(WaitForPrReviewService),
    processRunner,
    reviewComments,
    retriggerMerge,
    threadReplies,
    replyWindow,
  };
}

/**
 * A `gh api .../comments` invocation whose jq filter emitted the combined
 * `{completion, rateLimitEdit, reviewSkippedEdit}` object one poll asks for. jq emits `null`
 * for an empty half, so an omitted half is written out as `null`, not
 * dropped.
 */
export function rollingResult(payload: {
  completion?: unknown;
  rateLimitEdit?: unknown;
  reviewSkippedEdit?: unknown;
}): ProcessResult {
  return {
    exitCode: 0,
    stdout: `${JSON.stringify({
      completion: payload.completion ?? null,
      rateLimitEdit: payload.rateLimitEdit ?? null,
      reviewSkippedEdit: payload.reviewSkippedEdit ?? null,
    })}\n`,
    stderr: '',
  };
}

/** A `gh api .../comments` invocation whose only match is a completion candidate. */
export function completionResult(candidate: unknown): ProcessResult {
  return rollingResult({ completion: candidate });
}

/** A `gh api .../comments` invocation whose only match is a rate-limit-edit candidate. */
export function rateLimitEditResult(candidate: unknown): ProcessResult {
  return rollingResult({ rateLimitEdit: candidate });
}

/** A completion candidate whose extracted section is replaced wholesale. */
export function completionWithSection(section: string): ProcessResult {
  return completionResult({ ...COMPLETION_CANDIDATE, section });
}

/** Builds a `gh` result whose only match is a rate-limit comment with the given body. */
export function rateLimitedWithBody(body: string): ProcessResult {
  return {
    exitCode: 0,
    stdout: JSON.stringify({
      review: null,
      rateLimitComment: { ...RATE_LIMIT_COMMENT, body },
    }),
    stderr: '',
  };
}

/** Builds a `gh` result whose only match is a comment-update-failure comment with the given body. */
export function commentUpdateFailedWithBody(body: string): ProcessResult {
  return {
    exitCode: 0,
    stdout: JSON.stringify({
      review: null,
      rateLimitComment: null,
      commentUpdateFailedComment: { ...COMMENT_UPDATE_FAILED_COMMENT, body },
    }),
    stderr: '',
  };
}

/** Builds a `gh` result whose only match is a star-gate comment with the given body. */
export function starGatedWithBody(body: string): ProcessResult {
  return {
    exitCode: 0,
    stdout: JSON.stringify({
      review: null,
      rateLimitComment: null,
      commentUpdateFailedComment: null,
      starGateComment: { ...STAR_GATE_COMMENT, body },
    }),
    stderr: '',
  };
}

/**
 * Routes `gh pr view`, `gh api` and `gh pr comment` calls to canned results:
 * `prView` answers the review polls, `comments` the rolling-comment fetch, and
 * the trigger comment post always succeeds.
 */
export function mockGh(
  processRunner: MockProxy<ProcessRunnerService>,
  prView: ProcessResult,
  comments: ProcessResult = rollingResult({}),
): void {
  processRunner.run.mockImplementation((_command, args) => {
    if (args[1] === 'comment') {
      return Promise.resolve({ exitCode: 0, stdout: '', stderr: '' });
    }
    return Promise.resolve(args[0] === 'api' ? comments : prView);
  });
}

/** Runs one wait to completion by advancing fake timers 15 minutes. */
export async function runWait(
  service: WaitForPrReviewService,
  options: Parameters<WaitForPrReviewService['run']>[0],
): Promise<WaitForPrReviewResult> {
  const pending = service.run(options);
  await vi.advanceTimersByTimeAsync(15 * 60 * 1000);
  return pending;
}

/**
 * Registers fake timers for each test in the calling suite, optionally
 * pinned to a fixed system time, and restores real timers afterwards.
 */
export function useFakeTimersForWait(systemTime?: Date): void {
  beforeEach(() => {
    vi.useFakeTimers();
    if (systemTime) {
      vi.setSystemTime(systemTime);
    }
  });

  afterEach(() => {
    vi.useRealTimers();
  });
}
