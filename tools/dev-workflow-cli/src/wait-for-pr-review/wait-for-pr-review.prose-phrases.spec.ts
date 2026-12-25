import type { ProcessRunnerService } from '@blood-bowl-tracker/dev-workflow-shared';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';

import type { WaitForPrReviewService } from './wait-for-pr-review.service';
import {
  COMMENT_UPDATE_FAILED_COMMENT,
  commentUpdateFailedWithBody,
  createHarness,
  mockGh,
  OPTIONS,
  rateLimitedWithBody,
  runWait as runWaitWith,
  starGatedWithBody,
  useFakeTimersForWait,
} from './wait-for-pr-review.test-helpers';

/**
 * The service re-checks the coarse jq phrase match on prose only: case is
 * ignored and fenced code blocks are stripped before the phrase is tested.
 */
describe('WaitForPrReviewService prose phrase re-check', () => {
  let service: WaitForPrReviewService;
  let processRunner: MockProxy<ProcessRunnerService>;

  useFakeTimersForWait();

  beforeEach(async () => {
    ({ service, processRunner } = await createHarness());
  });

  /** Every `gh pr view` poll answers `prView`; the rolling comment and trigger post match nothing. */
  function mockPolls(prView: Parameters<typeof mockGh>[1]) {
    mockGh(processRunner, prView);
  }

  function runWait() {
    return runWaitWith(service, {
      ...OPTIONS,
      timeoutMs: 60_000,
      intervalMs: 30_000,
    });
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
