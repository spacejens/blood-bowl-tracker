import { Injectable } from '@nestjs/common';

import { WaitForPrReviewOptions } from './wait-for-pr-review-types';

const WAIT_FOR_PR_REVIEW_USAGE =
  'Usage: node dist/main.js wait-for-pr-review <pr-number> ' +
  '<developer-login> <since-epoch-seconds> ' +
  '[--timeout-ms=1200000] [--interval-ms=30000] [--exclude-review-id=<id>] ' +
  '[--exclude-comment-id=<id>] [--exclude-comment-update-failure-id=<id>] ' +
  '[--exclude-thread-reply-id=<id>] [--thread-replies-only] ' +
  '[--trigger-after=<epoch-seconds>] [--trigger-merge-main]';

/** Below this, `--interval-ms` would hammer `gh` in a tight loop. */
const MIN_INTERVAL_MS = 1000;

/** An epoch second is always positive, so 0 (what an empty value parses to) is a typo, not a request to trigger now. */
const MIN_TRIGGER_AFTER_EPOCH_SECONDS = 1;

/** A bare boolean flag; it takes no `=<value>`. */
const TRIGGER_MERGE_MAIN_FLAG = '--trigger-merge-main';

/** A bare boolean flag; it takes no `=<value>`. */
const THREAD_REPLIES_ONLY_FLAG = '--thread-replies-only';

/**
 * Turns `wait-for-pr-review`'s argv into its options object. Kept separate from
 * `main.ts` so the flag parsing and its validation are unit-testable — argv
 * comes in as a parameter rather than being read from `process` here.
 */
@Injectable()
export class WaitForPrReviewArgsService {
  parse(argv: readonly string[]): WaitForPrReviewOptions {
    const prNumber = argv.at(3);
    const developerLogin = argv.at(4);
    const sinceEpochSecondsRaw = argv.at(5);
    const sinceEpochSeconds = Number(sinceEpochSecondsRaw);
    if (
      prNumber === undefined ||
      !/^[1-9]\d*$/v.test(prNumber) ||
      developerLogin === undefined ||
      developerLogin === '' ||
      sinceEpochSecondsRaw === undefined ||
      sinceEpochSecondsRaw === '' ||
      !Number.isInteger(sinceEpochSeconds)
    ) {
      throw new Error(WAIT_FOR_PR_REVIEW_USAGE);
    }
    const flags = argv.slice(6);
    const excludeReviewId = this.readFlag(flags, 'exclude-review-id');
    const excludeCommentId = this.readFlag(flags, 'exclude-comment-id');
    const excludeCommentUpdateFailureId = this.readFlag(
      flags,
      'exclude-comment-update-failure-id',
    );
    const triggerAfterEpochSeconds = this.readIntFlag(
      flags,
      'trigger-after',
      MIN_TRIGGER_AFTER_EPOCH_SECONDS,
    );
    const triggerMergeMain = flags.includes(TRIGGER_MERGE_MAIN_FLAG);
    if (triggerMergeMain && triggerAfterEpochSeconds === undefined) {
      throw new Error(
        `${WAIT_FOR_PR_REVIEW_USAGE} (--trigger-merge-main requires --trigger-after)`,
      );
    }
    const excludeThreadReplyId = this.readFlag(
      flags,
      'exclude-thread-reply-id',
    );
    const threadRepliesOnly = flags.includes(THREAD_REPLIES_ONLY_FLAG);
    if (threadRepliesOnly && triggerAfterEpochSeconds !== undefined) {
      throw new Error(
        `${WAIT_FOR_PR_REVIEW_USAGE} (--thread-replies-only cannot be combined with --trigger-after)`,
      );
    }
    const timeoutMs = this.readIntFlag(flags, 'timeout-ms', 0);
    const intervalMs = this.readIntFlag(flags, 'interval-ms', MIN_INTERVAL_MS);
    return {
      prNumber,
      developerLogin,
      sinceEpochSeconds,
      ...(timeoutMs === undefined ? {} : { timeoutMs }),
      ...(intervalMs === undefined ? {} : { intervalMs }),
      ...(excludeReviewId === undefined ? {} : { excludeReviewId }),
      ...(excludeCommentId === undefined ? {} : { excludeCommentId }),
      ...(excludeCommentUpdateFailureId === undefined
        ? {}
        : { excludeCommentUpdateFailureId }),
      ...(excludeThreadReplyId === undefined ? {} : { excludeThreadReplyId }),
      ...(threadRepliesOnly ? { threadRepliesOnly } : {}),
      ...(triggerAfterEpochSeconds === undefined
        ? {}
        : { triggerAfterEpochSeconds }),
      ...(triggerMergeMain ? { triggerMergeMain } : {}),
    };
  }

  /** Reads `--<name>=<value>` from the flags region of argv; undefined when absent. */
  private readFlag(flags: readonly string[], name: string): string | undefined {
    const prefix = `--${name}=`;
    const flag = flags.find((arg) => arg.startsWith(prefix));
    return flag === undefined ? undefined : flag.slice(prefix.length);
  }

  /** Reads `--<name>=<integer>`; undefined when the flag is absent. */
  private readIntFlag(
    flags: readonly string[],
    name: string,
    minimum: number,
  ): number | undefined {
    const raw = this.readFlag(flags, name);
    if (raw === undefined) {
      return undefined;
    }
    const value = Number(raw);
    if (!Number.isInteger(value) || value < minimum) {
      throw new Error(`${WAIT_FOR_PR_REVIEW_USAGE} (bad --${name} value)`);
    }
    return value;
  }
}
