import type { ProcessRunnerService } from '@blood-bowl-tracker/dev-workflow-shared';
import { defined } from '@blood-bowl-tracker/test-support';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';

import type { PullRequestReviewCommentsService } from './pull-request-review-comments.service';
import type { ReviewRetriggerMergeService } from './review-retrigger-merge.service';
import type { WaitForPrReviewService } from './wait-for-pr-review.service';
import {
  COMPLETION_CANDIDATE,
  COMPLETION_REVIEW,
  createHarness,
  EMPTY,
  EMPTY_BODY_REVIEW,
  HEAD_REF_OID,
  jqProgramOf,
  mockGh,
  OPTIONS,
  prViewWithHeadCommit,
  RATE_LIMIT_EDIT_CANDIDATE,
  RATE_LIMIT_EDIT_SECTION,
  REVIEW,
  REVIEW_SKIPPED_CANDIDATE,
  REVIEW_SKIPPED_SECTION,
  rollingResult,
  runWait,
  STALE_SKIPPED_AT,
  useFakeTimersForWait,
} from './wait-for-pr-review.test-helpers';

type RunResult = Awaited<ReturnType<ProcessRunnerService['run']>>;

const SKIPPED_RESULT = {
  found: false,
  reviewSkipped: true,
  reviewSkippedComment: {
    id: expect.stringMatching(/^5263781074@[0-9a-f]{12}$/v) as unknown,
    body: REVIEW_SKIPPED_SECTION,
    submittedAt: REVIEW_SKIPPED_CANDIDATE.submittedAt,
  },
};

const TIMED_OUT = { found: false, timedOut: true };

/** A rolling-comment call whose only match is a skip-review block. */
function skipped(overrides: Record<string, unknown> = {}) {
  return rollingResult({
    reviewSkippedEdit: { ...REVIEW_SKIPPED_CANDIDATE, ...overrides },
  });
}

describe('WaitForPrReviewService review-skipped rolling comment', () => {
  useFakeTimersForWait();
  let service: WaitForPrReviewService;
  let processRunner: MockProxy<ProcessRunnerService>;
  let reviewComments: MockProxy<PullRequestReviewCommentsService>;
  let retriggerMerge: MockProxy<ReviewRetriggerMergeService>;

  beforeEach(async () => {
    ({ service, processRunner, reviewComments, retriggerMerge } =
      await createHarness());
  });

  /**
   * `gh pr view` always answers with the head and its commits; the rolling
   * call answers by its 1-based call number. Returns a reader for that count.
   */
  function rollingSequence(answer: (call: number) => RunResult) {
    let apiCalls = 0;
    processRunner.run.mockImplementation((_command, args) => {
      if (args[1] === 'comment') {
        return Promise.resolve({ exitCode: 0, stdout: '', stderr: '' });
      }
      if (args[0] !== 'api') {
        return Promise.resolve(prViewWithHeadCommit());
      }
      apiCalls += 1;
      return Promise.resolve(answer(apiCalls));
    });
    return () => apiCalls;
  }

  function triggerComments() {
    return processRunner.run.mock.calls.filter(
      ([, args]) => args[1] === 'comment',
    );
  }

  it('reports a skip already on the comment when the wait starts', async () => {
    mockGh(processRunner, prViewWithHeadCommit(), skipped());

    const result = await runWait(service, { ...OPTIONS, intervalMs: 30_000 });

    expect(result).toEqual(SKIPPED_RESULT);
    // One poll: the reviews call, then the rolling-comment call.
    expect(processRunner.run).toHaveBeenCalledTimes(2);
  });

  it('reports a comment that changes to skipped mid-wait', async () => {
    const apiCalls = rollingSequence((call) =>
      call < 3 ? rollingResult({}) : skipped(),
    );

    const result = await runWait(service, { ...OPTIONS, intervalMs: 30_000 });

    expect(result).toEqual(SKIPPED_RESULT);
    expect(apiCalls()).toBe(3);
  });

  it('ends a --trigger-after wait before its trigger fires, asking for nothing', async () => {
    mockGh(processRunner, prViewWithHeadCommit(), skipped());

    const result = await runWait(service, {
      ...OPTIONS,
      triggerAfterEpochSeconds: Math.floor(Date.now() / 1000) + 600,
      triggerMergeMain: true,
      timeoutMs: 1_800_000,
      intervalMs: 30_000,
    });

    expect(result).toEqual(SKIPPED_RESULT);
    expect(retriggerMerge.mergeMainAndPush).not.toHaveBeenCalled();
    expect(triggerComments()).toHaveLength(0);
  });

  it('keeps the retrigger report when the skip follows a trigger that fired', async () => {
    retriggerMerge.mergeMainAndPush.mockResolvedValue({ pushed: true });
    rollingSequence((call) => (call === 1 ? rollingResult({}) : skipped()));

    const result = await runWait(service, {
      ...OPTIONS,
      triggerAfterEpochSeconds: Math.floor(Date.now() / 1000),
      triggerMergeMain: true,
      timeoutMs: 1_200_000,
      intervalMs: 30_000,
    });

    expect(result).toEqual({
      ...SKIPPED_RESULT,
      retrigger: { method: 'merge-push' },
    });
    expect(retriggerMerge.mergeMainAndPush).toHaveBeenCalledTimes(1);
  });

  it('does not report a skip seen in the same poll that posted the trigger', async () => {
    retriggerMerge.mergeMainAndPush.mockResolvedValue({ pushed: true });
    const apiCalls = rollingSequence(() => skipped());

    const result = await runWait(service, {
      ...OPTIONS,
      triggerAfterEpochSeconds: Math.floor(Date.now() / 1000),
      triggerMergeMain: true,
      timeoutMs: 1_200_000,
      intervalMs: 30_000,
    });

    // Poll 1's answer predates the trigger and is suppressed; poll 2 reports it.
    expect(result).toEqual({
      ...SKIPPED_RESULT,
      retrigger: { method: 'merge-push' },
    });
    expect(apiCalls()).toBe(2);
  });

  it('reports a rolling rate-limit edit over a skip block', async () => {
    mockGh(
      processRunner,
      prViewWithHeadCommit(),
      rollingResult({
        rateLimitEdit: RATE_LIMIT_EDIT_CANDIDATE,
        reviewSkippedEdit: REVIEW_SKIPPED_CANDIDATE,
      }),
    );

    const result = await runWait(service, { ...OPTIONS, intervalMs: 30_000 });

    expect(result).toMatchObject({
      found: false,
      rateLimited: true,
      rateLimitComment: { body: RATE_LIMIT_EDIT_SECTION },
    });
    expect(result).not.toHaveProperty('reviewSkipped');
  });

  it('reports a fresh completion over a skip block', async () => {
    mockGh(
      processRunner,
      prViewWithHeadCommit(),
      rollingResult({
        completion: COMPLETION_CANDIDATE,
        reviewSkippedEdit: REVIEW_SKIPPED_CANDIDATE,
      }),
    );

    const result = await runWait(service, { ...OPTIONS, intervalMs: 30_000 });

    expect(result).toEqual({ found: true, review: COMPLETION_REVIEW });
  });

  it('reports a skip over an empty-bodied review that only carries inline comments', async () => {
    mockGh(
      processRunner,
      prViewWithHeadCommit({ review: EMPTY_BODY_REVIEW }),
      skipped(),
    );
    reviewComments.hasGenuineInlineComments.mockResolvedValue(true);

    const result = await runWait(service, { ...OPTIONS, intervalMs: 30_000 });

    expect(result).toEqual(SKIPPED_RESULT);
  });

  it('reports a review with body content without consulting the rolling comment', async () => {
    mockGh(processRunner, prViewWithHeadCommit({ review: REVIEW }), skipped());

    const result = await runWait(service, { ...OPTIONS, intervalMs: 30_000 });

    expect(result).toEqual({ found: true, review: REVIEW });
    expect(
      processRunner.run.mock.calls.filter(([, args]) => args[0] === 'api'),
    ).toHaveLength(0);
  });

  it('ignores a skip block last edited before the head commit', async () => {
    mockGh(
      processRunner,
      prViewWithHeadCommit(),
      skipped({ submittedAt: STALE_SKIPPED_AT }),
    );

    const result = await runWait(service, {
      ...OPTIONS,
      timeoutMs: 90_000,
      intervalMs: 30_000,
    });

    expect(result).toEqual(TIMED_OUT);
  });

  it('fails closed when the reviews call reports no commits', async () => {
    mockGh(processRunner, EMPTY, skipped());

    const result = await runWait(service, {
      ...OPTIONS,
      timeoutMs: 90_000,
      intervalMs: 30_000,
    });

    expect(result).toEqual(TIMED_OUT);
  });

  it('fails closed when no reported commit is the head', async () => {
    mockGh(
      processRunner,
      prViewWithHeadCommit({
        commits: [
          { oid: 'f'.repeat(40), committedDate: '2026-08-01T00:00:00Z' },
        ],
      }),
      skipped(),
    );

    const result = await runWait(service, {
      ...OPTIONS,
      timeoutMs: 90_000,
      intervalMs: 30_000,
    });

    expect(result).toEqual(TIMED_OUT);
  });

  it('ignores the phrase when it appears only inside a code span', async () => {
    mockGh(
      processRunner,
      prViewWithHeadCommit(),
      skipped({
        section:
          '\n> ## Review skipped\n> Quoted: `did not have any reviewable changes`\n',
      }),
    );

    const result = await runWait(service, {
      ...OPTIONS,
      timeoutMs: 90_000,
      intervalMs: 30_000,
    });

    expect(result).toEqual(TIMED_OUT);
  });

  it('ignores a draft-style skip notice', async () => {
    mockGh(
      processRunner,
      prViewWithHeadCommit(),
      skipped({
        section:
          '\n\n> [!IMPORTANT]\n> ## Review skipped\n> \n> Draft detected.\n> \n',
      }),
    );

    const result = await runWait(service, {
      ...OPTIONS,
      timeoutMs: 90_000,
      intervalMs: 30_000,
    });

    expect(result).toEqual(TIMED_OUT);
  });

  it('ignores a skip block whose id the caller already surfaced', async () => {
    mockGh(processRunner, prViewWithHeadCommit(), skipped());
    const first = await runWait(service, { ...OPTIONS, intervalMs: 30_000 });
    const surfacedId = (first as { reviewSkippedComment: { id: string } })
      .reviewSkippedComment.id;

    const result = await runWait(service, {
      ...OPTIONS,
      excludeCommentId: surfacedId,
      timeoutMs: 90_000,
      intervalMs: 30_000,
    });

    expect(result).toEqual(TIMED_OUT);
  });

  describe('when gh lists a full first page of commits without the head', () => {
    const FULL_PAGE = Array.from({ length: 100 }, (_, index) => ({
      oid: index.toString(16).padStart(40, '0'),
      committedDate: '2026-08-01T00:00:00Z',
    }));

    function routeCommitLookup(lookup: RunResult) {
      processRunner.run.mockImplementation((_command, args) => {
        if (args[1] === 'comment') {
          return Promise.resolve({ exitCode: 0, stdout: '', stderr: '' });
        }
        if (args[0] !== 'api') {
          return Promise.resolve(prViewWithHeadCommit({ commits: FULL_PAGE }));
        }
        return Promise.resolve(
          defined(args[1]).includes('/commits/') ? lookup : skipped(),
        );
      });
    }

    it('reads the head commit date from the commit itself', async () => {
      routeCommitLookup({
        exitCode: 0,
        stdout: '2026-08-16T09:00:00Z\n',
        stderr: '',
      });

      const result = await runWait(service, { ...OPTIONS, intervalMs: 30_000 });

      expect(result).toEqual(SKIPPED_RESULT);
      const lookup = processRunner.run.mock.calls.find(([, args]) =>
        args[1]?.includes('/commits/'),
      );
      expect(lookup?.[1]).toEqual([
        'api',
        `repos/{owner}/{repo}/commits/${HEAD_REF_OID}`,
        '--jq',
        '.commit.committer.date',
      ]);
    });

    it('still fails closed when the lookup fails', async () => {
      routeCommitLookup({ exitCode: 1, stdout: '', stderr: 'boom' });

      const result = await runWait(service, {
        ...OPTIONS,
        timeoutMs: 90_000,
        intervalMs: 30_000,
      });

      expect(result).toEqual(TIMED_OUT);
    });

    it('still fails closed when the lookup returns no date', async () => {
      routeCommitLookup({ exitCode: 0, stdout: 'null\n', stderr: '' });

      const result = await runWait(service, {
        ...OPTIONS,
        timeoutMs: 90_000,
        intervalMs: 30_000,
      });

      expect(result).toEqual(TIMED_OUT);
    });
    it('still fails closed when the lookup returns an unparseable date', async () => {
      routeCommitLookup({ exitCode: 0, stdout: 'not a date\n', stderr: '' });

      const result = await runWait(service, {
        ...OPTIONS,
        timeoutMs: 90_000,
        intervalMs: 30_000,
      });

      expect(result).toEqual(TIMED_OUT);
    });

    it('makes no lookup when the page is short of a full one', async () => {
      processRunner.run.mockImplementation((_command, args) =>
        Promise.resolve(
          args[0] === 'api'
            ? skipped()
            : prViewWithHeadCommit({ commits: FULL_PAGE.slice(1) }),
        ),
      );

      const result = await runWait(service, {
        ...OPTIONS,
        timeoutMs: 90_000,
        intervalMs: 30_000,
      });

      expect(result).toEqual(TIMED_OUT);
      expect(
        processRunner.run.mock.calls.filter(([, args]) =>
          args[1]?.includes('/commits/'),
        ),
      ).toHaveLength(0);
    });
  });

  it('makes no lookup when a full page contains the head', async () => {
    const page = Array.from({ length: 99 }, (_, index) => ({
      oid: index.toString(16).padStart(40, '0'),
      committedDate: '2026-08-01T00:00:00Z',
    })).concat([{ oid: HEAD_REF_OID, committedDate: '2026-08-16T09:00:00Z' }]);
    mockGh(processRunner, prViewWithHeadCommit({ commits: page }), skipped());

    const result = await runWait(service, { ...OPTIONS, intervalMs: 30_000 });

    expect(result).toEqual(SKIPPED_RESULT);
    expect(
      processRunner.run.mock.calls.filter(([, args]) =>
        args[1]?.includes('/commits/'),
      ),
    ).toHaveLength(0);
  });

  it('makes no lookup when the poll already holds a review', async () => {
    const fullPage = Array.from({ length: 100 }, (_, index) => ({
      oid: index.toString(16).padStart(40, '0'),
      committedDate: '2026-08-01T00:00:00Z',
    }));
    mockGh(
      processRunner,
      prViewWithHeadCommit({ review: REVIEW, commits: fullPage }),
    );

    const result = await runWait(service, { ...OPTIONS, intervalMs: 30_000 });

    expect(result).toEqual({ found: true, review: REVIEW });
    expect(
      processRunner.run.mock.calls.filter(([, args]) =>
        args[1]?.includes('/commits/'),
      ),
    ).toHaveLength(0);
  });

  it('lets a skip through when only a different id is excluded', async () => {
    mockGh(processRunner, prViewWithHeadCommit(), skipped());

    const result = await runWait(service, {
      ...OPTIONS,
      excludeCommentId: '1@aaaaaaaaaaaa',
      intervalMs: 30_000,
    });

    expect(result).toEqual(SKIPPED_RESULT);
  });

  it('asks for the commits and the marker-bounded skip block', async () => {
    mockGh(processRunner, prViewWithHeadCommit(), skipped());

    await runWait(service, { ...OPTIONS, intervalMs: 30_000 });

    const [, reviewsArgs] = defined(processRunner.run.mock.calls[0]);
    expect(reviewsArgs[4]).toBe('reviews,comments,headRefOid,commits');
    expect(jqProgramOf(reviewsArgs)).toContain(
      'commits: [(.commits // [])[] | {oid, committedDate}]',
    );
    const [, rollingArgs] = defined(processRunner.run.mock.calls[1]);
    const program = jqProgramOf(rollingArgs);
    expect(program).toContain('reviewSkippedEdit: (');
    expect(program).toContain(
      'contains("<!-- This is an auto-generated comment: skip review by coderabbit.ai -->")',
    );
    expect(program).toContain(
      '<!-- end of auto-generated comment: skip review by coderabbit.ai -->',
    );
    expect(program).toContain(
      'test("did not have any reviewable changes|no reviewable changes"; "i")',
    );
  });
});
