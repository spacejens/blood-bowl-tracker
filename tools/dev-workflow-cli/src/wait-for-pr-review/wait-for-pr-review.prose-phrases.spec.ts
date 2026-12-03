import { ProcessRunnerService } from '@blood-bowl-tracker/cli-shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MockProxy } from 'vitest-mock-extended';

import { WaitForPrReviewService } from './wait-for-pr-review.service';
import {
  COMMENT_UPDATE_FAILED_COMMENT,
  commentUpdateFailedWithBody,
  createHarness,
  OPTIONS,
  rateLimitedWithBody,
  rollingResult,
  starGatedWithBody,
} from './wait-for-pr-review.test-helpers';

type RunResult = Awaited<ReturnType<ProcessRunnerService['run']>>;

/**
 * The service re-checks the coarse jq phrase match on prose only: case is
 * ignored and fenced code blocks are stripped before the phrase is tested.
 */
describe('WaitForPrReviewService prose phrase re-check', () => {
  let service: WaitForPrReviewService;
  let processRunner: MockProxy<ProcessRunnerService>;

  beforeEach(async () => {
    vi.useFakeTimers();
    ({ service, processRunner } = await createHarness());
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  /** Every `gh pr view` poll answers `prView`; the rolling comment and trigger post match nothing. */
  function mockPolls(prView: RunResult) {
    processRunner.run.mockImplementation((_command, args) => {
      if (args[1] === 'comment') {
        return Promise.resolve({ exitCode: 0, stdout: '', stderr: '' });
      }
      return Promise.resolve(args[0] === 'api' ? rollingResult({}) : prView);
    });
  }

  async function runWait() {
    const pending = service.run({
      ...OPTIONS,
      timeoutMs: 60_000,
      intervalMs: 30_000,
    });
    await vi.advanceTimersByTimeAsync(15 * 60 * 1000);
    return pending;
  }

  function triggerCalls() {
    return processRunner.run.mock.calls.filter(
      (call) => call[1][1] === 'comment',
    );
  }

  it('matches the star-gate phrase regardless of case', async () => {
    mockPolls(
      starGatedWithBody('This repository DOES NOT RECEIVE AUTOMATIC REVIEWS.'),
    );

    await runWait();

    expect(triggerCalls()).toHaveLength(1);
  });

  it('matches the comment-update-failure phrase regardless of case', async () => {
    mockPolls(
      commentUpdateFailedWithBody(
        "CODERABBIT COULDN'T UPDATE ITS EXISTING COMMENT.",
      ),
    );

    const result = await runWait();

    expect(result).toMatchObject({
      commentUpdateFailed: true,
      commentUpdateFailedComment: {
        ...COMMENT_UPDATE_FAILED_COMMENT,
        body: "CODERABBIT COULDN'T UPDATE ITS EXISTING COMMENT.",
      },
    });
  });

  it('does not treat a phrase inside a multi-line fenced code block as a rate limit', async () => {
    mockPolls(
      rateLimitedWithBody(
        'Commit log:\n```\nfix: handle the rate limit exceeded case\n```\ndone',
      ),
    );

    const result = await runWait();

    expect(result).toEqual({ found: false, timedOut: true });
  });
});
