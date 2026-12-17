import { UpsertRecorderService } from '@blood-bowl-tracker/import-shared';
import { Injectable } from '@nestjs/common';

/**
 * The exit code of an import run that stopped early because the API stayed
 * unreachable. Distinct from 2, which means the run finished with transport
 * failures.
 */
const API_UNREACHABLE_EXIT_CODE = 3;

/**
 * The import tools' abort handler for cli-shared's `runApp`: claims a run
 * that threw ApiUnreachableError, prints why it stopped and that a re-run is
 * expected to import the rest, and ends it with exit code 3. The errors the
 * run collected before stopping are not printed; a re-run reproduces any
 * real data error.
 */
@Injectable()
export class ApiUnreachableAbortService {
  constructor(private readonly recorder: UpsertRecorderService) {}

  /** Exit code 3 after printing the message, or undefined for any other failure. */
  onAbort(error: unknown): number | undefined {
    const unreachable = this.recorder.findApiUnreachable(error);
    if (unreachable === undefined) {
      return undefined;
    }
    console.error(
      `Import stopped early: the API could not be reached after ${unreachable.consecutiveFailures} ` +
        'consecutive requests that had used all their retries. Records sent before that were ' +
        'imported; re-running the import is expected to import the rest.',
    );
    return API_UNREACHABLE_EXIT_CODE;
  }
}
