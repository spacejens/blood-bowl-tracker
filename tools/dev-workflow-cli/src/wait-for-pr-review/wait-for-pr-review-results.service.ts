import { Injectable } from '@nestjs/common';

import { RateLimitWaitTimeService } from './rate-limit-wait-time.service';
import {
  CodeRabbitComment,
  ReplyCheckState,
  WaitForPrReviewResult,
} from './wait-for-pr-review-types';

/** Shapes the non-review results `WaitForPrReviewService` can end a wait with. */
@Injectable()
export class WaitForPrReviewResultsService {
  constructor(private readonly rateLimitWaitTime: RateLimitWaitTimeService) {}

  rateLimited(comment: CodeRabbitComment): WaitForPrReviewResult {
    const availableAtEpochSeconds = this.rateLimitWaitTime.availableAt(comment);
    return {
      found: false,
      rateLimited: true,
      rateLimitComment: comment,
      ...(availableAtEpochSeconds === undefined
        ? {}
        : { availableAtEpochSeconds }),
    };
  }

  /**
   * No `availableAtEpochSeconds` equivalent: unlike the rate-limit comment,
   * CodeRabbit's text for this failure states no wait duration, so the caller
   * falls back to an immediate retry.
   */
  commentUpdateFailed(comment: CodeRabbitComment): WaitForPrReviewResult {
    return {
      found: false,
      commentUpdateFailed: true,
      commentUpdateFailedComment: comment,
    };
  }

  /**
   * CodeRabbit had nothing to review in the latest push. No wait duration. The
   * freshness guard against the head commit keeps a stale skip block from
   * matching a later wait, and a caller that already acted on this one passes
   * its `id` as `--exclude-comment-id`.
   */
  reviewSkipped(comment: CodeRabbitComment): WaitForPrReviewResult {
    return { found: false, reviewSkipped: true, reviewSkippedComment: comment };
  }

  /**
   * The timeout result, flagged when the last thread-reply lookup failed so
   * the caller does not mistake "never inspected" for "no reply pending".
   * The flag stays off when the check never ran (a scheduled trigger).
   */
  /** Flags the timeout when the thread-reply check was active but never verified. */
  timedOut(replyCheck: ReplyCheckState): WaitForPrReviewResult {
    return replyCheck.active && !replyCheck.verified
      ? { found: false, timedOut: true, threadReplyCheckFailed: true }
      : { found: false, timedOut: true };
  }
}
