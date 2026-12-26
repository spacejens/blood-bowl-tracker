import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { RateLimitWaitTimeService } from './rate-limit-wait-time.service';
import { WaitForPrReviewResultsService } from './wait-for-pr-review-results.service';
import type { CodeRabbitComment } from './wait-for-pr-review-types';

const COMMENT = {
  id: 'IC_1',
  body: 'body',
  submittedAt: '2026-08-11T10:00:00Z',
} as unknown as CodeRabbitComment;

describe('WaitForPrReviewResultsService', () => {
  let service: WaitForPrReviewResultsService;
  let rateLimitWaitTime: MockProxy<RateLimitWaitTimeService>;

  beforeEach(async () => {
    rateLimitWaitTime = mock<RateLimitWaitTimeService>();
    const moduleRef = await Test.createTestingModule({
      providers: [
        WaitForPrReviewResultsService,
        { provide: RateLimitWaitTimeService, useValue: rateLimitWaitTime },
      ],
    }).compile();
    service = moduleRef.get(WaitForPrReviewResultsService);
  });

  it('includes the availability epoch when the comment states one', () => {
    rateLimitWaitTime.availableAt.mockReturnValue(1234);

    expect(service.rateLimited(COMMENT)).toEqual({
      found: false,
      rateLimited: true,
      rateLimitComment: COMMENT,
      availableAtEpochSeconds: 1234,
    });
  });

  it('omits the availability epoch when none can be parsed', () => {
    rateLimitWaitTime.availableAt.mockReturnValue(undefined);

    expect(service.rateLimited(COMMENT)).toEqual({
      found: false,
      rateLimited: true,
      rateLimitComment: COMMENT,
    });
  });

  it('reports a comment-update failure', () => {
    expect(service.commentUpdateFailed(COMMENT)).toEqual({
      found: false,
      commentUpdateFailed: true,
      commentUpdateFailedComment: COMMENT,
    });
  });

  it('reports a skipped review pass', () => {
    expect(service.reviewSkipped(COMMENT)).toEqual({
      found: false,
      reviewSkipped: true,
      reviewSkippedComment: COMMENT,
    });
  });

  it('flags a timeout only when the thread-reply lookup failed', () => {
    expect(service.timedOut({ active: true, verified: false })).toEqual({
      found: false,
      timedOut: true,
      threadReplyCheckFailed: true,
    });
    expect(service.timedOut({ active: true, verified: true })).toEqual({
      found: false,
      timedOut: true,
    });
    expect(service.timedOut({ active: false, verified: false })).toEqual({
      found: false,
      timedOut: true,
    });
  });
});
