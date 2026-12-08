import { Injectable } from '@nestjs/common';

import {
  FINAL_LOOKUP_MARGIN_MS,
  WaitForPrReviewOptions,
} from './wait-for-pr-review-types';

/** Schedules the thread-reply lookups of a wait. */
@Injectable()
export class ReplyWindowService {
  /**
   * The inter-poll sleep: one interval, except that a replies-only wait
   * clamps the sleep that would leave its last lookup more than
   * `FINAL_LOOKUP_MARGIN_MS` before the deadline, so one more lookup runs
   * just before the window closes and a reply posted in the final interval
   * is not missed. Once that last lookup has run, the sleep ends at the
   * deadline itself, so the wait never overshoots its timeout.
   */
  sleepMs(
    options: WaitForPrReviewOptions,
    deadline: number,
    intervalMs: number,
  ): number {
    const remainingMs = deadline - Date.now();
    if (options.threadRepliesOnly !== true || remainingMs > intervalMs) {
      return intervalMs;
    }
    return remainingMs > FINAL_LOOKUP_MARGIN_MS
      ? remainingMs - FINAL_LOOKUP_MARGIN_MS
      : remainingMs;
  }
}
