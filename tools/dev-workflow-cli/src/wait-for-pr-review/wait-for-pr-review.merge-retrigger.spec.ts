import type { ProcessRunnerService } from '@blood-bowl-tracker/dev-workflow-shared';
import { defined } from '@blood-bowl-tracker/test-support';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';

import type { ReviewRetriggerMergeService } from './review-retrigger-merge.service';
import type { WaitForPrReviewService } from './wait-for-pr-review.service';
import {
  createHarness,
  EMPTY,
  FOUND,
  OPTIONS,
  RATE_LIMIT_COMMENT,
  RATE_LIMITED,
  REVIEW,
  rollingResult,
  STAR_GATED,
} from './wait-for-pr-review.test-helpers';
import type { WaitForPrReviewOptions } from './wait-for-pr-review-types';

/**
 * `--trigger-merge-main` turns the caller-requested trigger into a merge of
 * `main` plus a push, keeping the review comment only as the fallback for a
 * no-op or failed merge. The star-gate trigger is not a rate-limit wait and
 * always comments.
 */
describe('WaitForPrReviewService merge-main retrigger', () => {
  let service: WaitForPrReviewService;
  let processRunner: MockProxy<ProcessRunnerService>;
  let retriggerMerge: MockProxy<ReviewRetriggerMergeService>;

  beforeEach(async () => {
    vi.useFakeTimers();
    ({ service, processRunner, retriggerMerge } = await createHarness());
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  type RunResult = Awaited<ReturnType<ProcessRunnerService['run']>>;

  /**
   * Answers each `gh pr view` poll from `prViews` in order (the last entry
   * repeats), every `gh api .../comments` call with no match, and every
   * `gh pr comment` post with success.
   */
  function mockPolls(...prViews: RunResult[]) {
    let index = 0;
    processRunner.run.mockImplementation((_command, args) => {
      if (args[1] === 'comment') {
        return Promise.resolve({ exitCode: 0, stdout: '', stderr: '' });
      }
      if (args[0] === 'api') {
        return Promise.resolve(rollingResult({}));
      }
      const result = defined(prViews[Math.min(index, prViews.length - 1)]);
      index += 1;
      return Promise.resolve(result);
    });
  }

  /** The `gh pr comment` trigger posts' args. */
  function commentPosts(): (readonly string[])[] {
    return processRunner.run.mock.calls
      .filter((call) => call[1][1] === 'comment')
      .map((call) => call[1]);
  }

  /** How many `gh pr view` polls ran. */
  function polls(): number {
    return processRunner.run.mock.calls.filter(
      (call) => call[1][0] === 'pr' && call[1][1] === 'view',
    ).length;
  }

  const CONFLICT_FAILURE =
    'git merge origin/main --no-edit failed: Automatic merge failed; fix conflicts and then commit the result.';

  /** A due trigger with the merge flag set, unless overridden. */
  function options(
    overrides: Partial<WaitForPrReviewOptions> = {},
  ): WaitForPrReviewOptions {
    return {
      ...OPTIONS,
      triggerAfterEpochSeconds: Math.floor(Date.now() / 1000),
      triggerMergeMain: true,
      timeoutMs: 120_000,
      intervalMs: 30_000,
      ...overrides,
    };
  }

  async function runWait(waitOptions: WaitForPrReviewOptions) {
    const pending = service.run(waitOptions);
    await vi.advanceTimersByTimeAsync(15 * 60 * 1000);
    return pending;
  }

  it('pushes the merge instead of commenting when it creates a commit', async () => {
    mockPolls(EMPTY);
    retriggerMerge.mergeMainAndPush.mockResolvedValue({ pushed: true });

    const result = await runWait(options());

    expect(retriggerMerge.mergeMainAndPush).toHaveBeenCalledTimes(1);
    expect(retriggerMerge.mergeMainAndPush).toHaveBeenCalledWith(120_000);
    expect(commentPosts()).toHaveLength(0);
    expect(result).toEqual({
      found: false,
      timedOut: true,
      retrigger: { method: 'merge-push' },
    });
  });

  it('comments when the merge brought in nothing new', async () => {
    mockPolls(EMPTY);
    retriggerMerge.mergeMainAndPush.mockResolvedValue({ pushed: false });

    const result = await runWait(options());

    expect(commentPosts()).toEqual([
      ['pr', 'comment', '392', '--body', '@coderabbitai review'],
    ]);
    expect(result).toEqual({
      found: false,
      timedOut: true,
      retrigger: { method: 'comment' },
    });
  });

  it('comments and reports the failure when a git step other than a conflicting merge failed', async () => {
    mockPolls(EMPTY);
    const failure =
      "git push failed: error: failed to push some refs to 'github.com:owner/repo.git'";
    retriggerMerge.mergeMainAndPush.mockResolvedValue({
      pushed: false,
      failure,
    });

    const result = await runWait(options());

    expect(commentPosts()).toHaveLength(1);
    expect(result).toEqual({
      found: false,
      timedOut: true,
      retrigger: { method: 'comment', mergeFailure: failure },
    });
  });

  it('ends the wait at once on a merge conflict, posting no comment', async () => {
    mockPolls(EMPTY);
    retriggerMerge.mergeMainAndPush.mockResolvedValue({
      pushed: false,
      conflict: true,
      failure: CONFLICT_FAILURE,
    });

    // No timer is advanced: the result must arrive without any sleep.
    const result = await service.run(options());

    expect(result).toEqual({
      found: false,
      mergeConflict: true,
      retrigger: { method: 'none', mergeFailure: CONFLICT_FAILURE },
    });
    expect(commentPosts()).toHaveLength(0);
    expect(polls()).toBe(1);
  });

  it('reports no merge failure for a conflict that names none', async () => {
    mockPolls(EMPTY);
    retriggerMerge.mergeMainAndPush.mockResolvedValue({
      pushed: false,
      conflict: true,
    });

    const result = await service.run(options());

    expect(result.retrigger).not.toHaveProperty('mergeFailure');
  });

  it('reports the conflict rather than a rate limit seen in the same poll', async () => {
    mockPolls(RATE_LIMITED);
    retriggerMerge.mergeMainAndPush.mockResolvedValue({
      pushed: false,
      conflict: true,
      failure: CONFLICT_FAILURE,
    });

    const result = await service.run(options());

    expect(result).toEqual({
      found: false,
      mergeConflict: true,
      retrigger: { method: 'none', mergeFailure: CONFLICT_FAILURE },
    });
    expect(commentPosts()).toHaveLength(0);
  });

  it('still returns a review found before the trigger, never merging', async () => {
    mockPolls(FOUND);
    retriggerMerge.mergeMainAndPush.mockResolvedValue({
      pushed: false,
      conflict: true,
      failure: CONFLICT_FAILURE,
    });

    const result = await service.run(options());

    expect(retriggerMerge.mergeMainAndPush).not.toHaveBeenCalled();
    expect(result).toEqual({ found: true, review: REVIEW });
  });

  it('reports the retrigger alongside a review found after the push', async () => {
    mockPolls(EMPTY, FOUND);
    retriggerMerge.mergeMainAndPush.mockResolvedValue({ pushed: true });

    const result = await runWait(options());

    expect(result).toEqual({
      found: true,
      review: REVIEW,
      retrigger: { method: 'merge-push' },
    });
  });

  it('reports the retrigger alongside a fresh rate limit after the push', async () => {
    mockPolls(RATE_LIMITED);
    retriggerMerge.mergeMainAndPush.mockResolvedValue({ pushed: true });

    const result = await runWait(options());

    expect(retriggerMerge.mergeMainAndPush).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({
      found: false,
      rateLimited: true,
      retrigger: { method: 'merge-push' },
    });
  });

  it('reports a rate-limit comment first seen after the push', async () => {
    mockPolls(EMPTY, RATE_LIMITED);
    retriggerMerge.mergeMainAndPush.mockResolvedValue({ pushed: true });

    const result = await runWait(options());

    expect(retriggerMerge.mergeMainAndPush).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({
      found: false,
      rateLimited: true,
      rateLimitComment: RATE_LIMIT_COMMENT,
      retrigger: { method: 'merge-push' },
    });
  });

  it('gives the fallback comment only the time the merge left', async () => {
    mockPolls(EMPTY);
    retriggerMerge.mergeMainAndPush.mockImplementation(() => {
      // Moves the clock without running timers, so the wait's own sleeps
      // stay put while the merge "takes" 100 seconds.
      vi.setSystemTime(Date.now() + 100_000);
      return Promise.resolve({ pushed: false });
    });

    await runWait(options());

    expect(retriggerMerge.mergeMainAndPush).toHaveBeenCalledWith(120_000);
    const commentCall = processRunner.run.mock.calls.find(
      (call) => call[1][1] === 'comment',
    );
    expect(commentCall?.[2]).toBe(20_000);
  });

  it('starts no merge when the poll ran past the deadline', async () => {
    mockPolls(EMPTY);
    const poll = processRunner.run.getMockImplementation();
    processRunner.run.mockImplementation((command, args, timeoutMs) => {
      if (args[0] === 'pr' && args[1] === 'view') {
        vi.setSystemTime(Date.now() + 130_000);
      }
      return poll?.(command, args, timeoutMs) as ReturnType<
        ProcessRunnerService['run']
      >;
    });

    const result = await runWait(options());

    expect(retriggerMerge.mergeMainAndPush).not.toHaveBeenCalled();
    expect(commentPosts()).toHaveLength(1);
    expect(result).toEqual({
      found: false,
      timedOut: true,
      retrigger: {
        method: 'comment',
        mergeFailure:
          'the wait deadline had already passed; no merge was started',
      },
    });
  });

  it('gives the merge exactly the time the poll left of the wait', async () => {
    mockPolls(EMPTY);
    const poll = processRunner.run.getMockImplementation();
    processRunner.run.mockImplementation((command, args, timeoutMs) => {
      if (args[0] === 'pr' && args[1] === 'view') {
        vi.setSystemTime(Date.now() + 100_000);
      }
      return poll?.(command, args, timeoutMs) as ReturnType<
        ProcessRunnerService['run']
      >;
    });
    retriggerMerge.mergeMainAndPush.mockResolvedValue({ pushed: true });

    await runWait(options());

    expect(retriggerMerge.mergeMainAndPush).toHaveBeenCalledWith(20_000);
  });

  it('reports no method when the fallback comment could not be posted', async () => {
    mockPolls(EMPTY);
    const poll = processRunner.run.getMockImplementation();
    processRunner.run.mockImplementation((command, args, timeoutMs) => {
      if (args[1] === 'comment') {
        return Promise.resolve({ exitCode: 1, stdout: '', stderr: 'boom' });
      }
      return poll?.(command, args, timeoutMs) as ReturnType<
        ProcessRunnerService['run']
      >;
    });
    retriggerMerge.mergeMainAndPush.mockResolvedValue({ pushed: false });

    const result = await runWait(options());

    expect(result).toStrictEqual({
      found: false,
      timedOut: true,
      retrigger: { method: 'none' },
    });
  });

  it('comments and never merges without the flag', async () => {
    mockPolls(EMPTY);

    const result = await runWait(options({ triggerMergeMain: false }));

    expect(retriggerMerge.mergeMainAndPush).not.toHaveBeenCalled();
    expect(commentPosts()).toHaveLength(1);
    expect(result).toEqual({ found: false, timedOut: true });
  });

  it('comments for a star-gate trigger even with the flag set', async () => {
    mockPolls(STAR_GATED, EMPTY);

    const result = await runWait(
      options({
        triggerAfterEpochSeconds: Math.floor(Date.now() / 1000) + 3600,
      }),
    );

    expect(retriggerMerge.mergeMainAndPush).not.toHaveBeenCalled();
    expect(commentPosts()).toHaveLength(1);
    expect(result).toEqual({ found: false, timedOut: true });
  });

  it('comments for a star-gate trigger even when the trigger instant has passed', async () => {
    mockPolls(STAR_GATED, EMPTY);

    const result = await runWait(options());

    expect(retriggerMerge.mergeMainAndPush).not.toHaveBeenCalled();
    expect(commentPosts()).toEqual([
      ['pr', 'comment', '392', '--body', '@coderabbitai review'],
    ]);
    expect(result).toEqual({ found: false, timedOut: true });
  });

  it('reports no retrigger when the trigger instant is never reached', async () => {
    mockPolls(EMPTY);

    const result = await runWait(
      options({
        triggerAfterEpochSeconds: Math.floor(Date.now() / 1000) + 3600,
      }),
    );

    expect(retriggerMerge.mergeMainAndPush).not.toHaveBeenCalled();
    expect(commentPosts()).toHaveLength(0);
    expect(result).toEqual({ found: false, timedOut: true });
  });
});
