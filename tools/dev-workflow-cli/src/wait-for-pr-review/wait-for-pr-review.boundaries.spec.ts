import type { ProcessRunnerService } from '@blood-bowl-tracker/dev-workflow-shared';
import { defined } from '@blood-bowl-tracker/test-support';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';

import type { PullRequestReviewCommentsService } from './pull-request-review-comments.service';
import type { ReviewRetriggerMergeService } from './review-retrigger-merge.service';
import type { WaitForPrReviewService } from './wait-for-pr-review.service';
import {
  COMPLETION_CANDIDATE,
  completionResult,
  createHarness,
  EMPTY,
  EMPTY_BODY_FOUND,
  EMPTY_BODY_REVIEW,
  FOUND,
  foundReview,
  jqProgramOf,
  mockGh as mockGhWith,
  OPTIONS,
  RATE_LIMIT_COMMENT,
  RATE_LIMIT_EDIT_CANDIDATE,
  RATE_LIMITED,
  rateLimitEditResult,
  rollingResult,
  runWait as runWaitWith,
  useFakeTimersForWait,
} from './wait-for-pr-review.test-helpers';

/**
 * Pins the edges of the wait loop: the instant a deadline or trigger time
 * counts as reached, which `gh` failures are ignored, and which optional
 * fields a result carries. Time is a fixed system time on a whole second, so
 * "exactly at the boundary" is an integer comparison, never a real clock.
 */
describe('WaitForPrReviewService boundaries', () => {
  const START = new Date('2026-08-11T12:00:00Z');
  let service: WaitForPrReviewService;
  let processRunner: MockProxy<ProcessRunnerService>;
  let reviewComments: MockProxy<PullRequestReviewCommentsService>;
  let retriggerMerge: MockProxy<ReviewRetriggerMergeService>;

  useFakeTimersForWait(START);

  beforeEach(async () => {
    ({ service, processRunner, reviewComments, retriggerMerge } =
      await createHarness());
  });

  function mockGh(
    prView: Parameters<typeof mockGhWith>[1],
    comments?: Parameters<typeof mockGhWith>[2],
  ) {
    mockGhWith(processRunner, prView, comments);
  }

  function runWait(options: Parameters<typeof runWaitWith>[1]) {
    return runWaitWith(service, options);
  }

  it('reports the timeout without another sleep when a poll ends exactly at the deadline', async () => {
    processRunner.run.mockImplementation(() => {
      vi.setSystemTime(new Date(START.getTime() + 60_000));
      return Promise.resolve(EMPTY);
    });
    let settled = false;

    const pending = service
      .run({ ...OPTIONS, timeoutMs: 60_000, intervalMs: 30_000 })
      .then((result) => {
        settled = true;
        return result;
      });
    await vi.advanceTimersByTimeAsync(0);

    expect(settled).toBe(true);
    await expect(pending).resolves.toEqual({
      found: false,
      timedOut: true,
      threadReplyCheckFailed: true,
    });
  });

  it('ignores a review printed by a failed reviews call', async () => {
    mockGh({ ...FOUND, exitCode: 1 });

    const result = await runWait({
      ...OPTIONS,
      timeoutMs: 60_000,
      intervalMs: 30_000,
    });

    expect(result).toEqual({ found: false, timedOut: true });
  });

  it('ignores a completion printed by a failed rolling-comment call', async () => {
    mockGh(EMPTY, {
      ...completionResult(COMPLETION_CANDIDATE),
      exitCode: 1,
    });

    const result = await runWait({
      ...OPTIONS,
      timeoutMs: 60_000,
      intervalMs: 30_000,
    });

    expect(result).toEqual({ found: false, timedOut: true });
  });

  it('verifies a review whose body is only whitespace instead of trusting it', async () => {
    mockGh(foundReview({ ...EMPTY_BODY_REVIEW, body: ' \n\t ' }));
    reviewComments.hasGenuineInlineComments.mockResolvedValue(false);

    const result = await runWait({
      ...OPTIONS,
      timeoutMs: 60_000,
      intervalMs: 30_000,
    });

    expect(result).toEqual({ found: false, timedOut: true });
    expect(reviewComments.hasGenuineInlineComments).toHaveBeenCalledWith(
      'PRR_empty1',
      expect.any(Number),
    );
  });

  it('keeps excluding a discarded empty review when the same poll also matched a rate-limit edit', async () => {
    mockGh(EMPTY_BODY_FOUND, rateLimitEditResult(RATE_LIMIT_EDIT_CANDIDATE));
    reviewComments.hasGenuineInlineComments.mockResolvedValue(false);

    const pending = service.run({
      ...OPTIONS,
      triggerAfterEpochSeconds: START.getTime() / 1000,
      timeoutMs: 120_000,
      intervalMs: 30_000,
    });
    await vi.advanceTimersByTimeAsync(15 * 60 * 1000);
    await pending;

    const views = processRunner.run.mock.calls.filter(
      (call) => call[1][1] === 'view',
    );
    expect(views.length).toBeGreaterThan(1);
    expect(jqProgramOf(defined(views[1])[1])).toContain('.id != "PRR_empty1"');
  });

  it('posts the trigger on the poll that lands exactly on the trigger instant', async () => {
    mockGh(EMPTY);

    const pending = service.run({
      ...OPTIONS,
      triggerAfterEpochSeconds: START.getTime() / 1000,
      timeoutMs: 120_000,
      intervalMs: 30_000,
    });
    await vi.advanceTimersByTimeAsync(0);

    const triggers = processRunner.run.mock.calls.filter(
      (call) => call[1][1] === 'comment',
    );
    expect(triggers).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(15 * 60 * 1000);
    await pending;
  });

  it('skips the merge when exactly no time is left for it', async () => {
    processRunner.run.mockImplementation((_command, args) => {
      if (args[1] === 'comment') {
        return Promise.resolve({ exitCode: 0, stdout: '', stderr: '' });
      }
      if (args[0] === 'api') {
        vi.setSystemTime(new Date(START.getTime() + 60_000));
        return Promise.resolve(rollingResult({}));
      }
      return Promise.resolve(EMPTY);
    });

    const result = await runWait({
      ...OPTIONS,
      triggerAfterEpochSeconds: START.getTime() / 1000,
      triggerMergeMain: true,
      timeoutMs: 60_000,
      intervalMs: 30_000,
    });

    expect(retriggerMerge.mergeMainAndPush).not.toHaveBeenCalled();
    expect(result).toMatchObject({ found: false, timedOut: true });
  });

  it('omits mergeFailure from the report when the merge gave no failure line', async () => {
    mockGh(EMPTY);
    retriggerMerge.mergeMainAndPush.mockResolvedValue({ pushed: false });

    const result = await runWait({
      ...OPTIONS,
      triggerAfterEpochSeconds: START.getTime() / 1000,
      triggerMergeMain: true,
      timeoutMs: 60_000,
      intervalMs: 30_000,
    });

    expect(result).toHaveProperty('retrigger', { method: 'comment' });
    expect(Object.keys((result as { retrigger: object }).retrigger)).toEqual([
      'method',
    ]);
  });

  it('reports method none when posting the trigger comment throws', async () => {
    processRunner.run.mockImplementation((_command, args) => {
      if (args[1] === 'comment') {
        return Promise.reject(new Error('gh not found'));
      }
      return Promise.resolve(args[0] === 'api' ? rollingResult({}) : EMPTY);
    });
    retriggerMerge.mergeMainAndPush.mockResolvedValue({
      pushed: false,
      failure: 'push rejected',
    });

    const result = await runWait({
      ...OPTIONS,
      triggerAfterEpochSeconds: START.getTime() / 1000,
      triggerMergeMain: true,
      timeoutMs: 60_000,
      intervalMs: 30_000,
    });

    expect(result).toMatchObject({
      retrigger: { method: 'none', mergeFailure: 'push rejected' },
    });
  });

  it('omits availableAtEpochSeconds when the rate-limit comment states no wait', async () => {
    mockGh(RATE_LIMITED);

    const result = await runWait({ ...OPTIONS, timeoutMs: 60_000 });

    expect(Object.keys(result).sort()).toEqual([
      'found',
      'rateLimitComment',
      'rateLimited',
    ]);
    expect(result).toMatchObject({ rateLimitComment: RATE_LIMIT_COMMENT });
  });
});
