import type { RunAbortHandler } from '@blood-bowl-tracker/cli-shared';
import { TpBlockedError } from '@blood-bowl-tracker/scrape-tp';
import { Injectable } from '@nestjs/common';

/**
 * The abort handler for `runApp`: claims a run that TP stopped, by a block or
 * a given-up 429 (a TpBlockedError too), and prints when TP may be tried
 * again. A stack trace would only bury that.
 */
@Injectable()
export class TpBlockedAbortService implements RunAbortHandler {
  /** Exit code 1 after printing the message, or undefined for any other failure. */
  onAbort(error: unknown): number | undefined {
    if (!(error instanceof TpBlockedError)) {
      return undefined;
    }
    console.error(
      `download-tp stopped: TP is refusing requests (HTTP ${error.httpStatus}). Files already written are kept; TP may next be tried after ${error.retryAt.toISOString()}.`,
    );
    return 1;
  }
}
