/** Options for {@link ApiUnreachableError}. */
export interface ApiUnreachableErrorOptions {
  /** How many requests in a row used all their retries without an answer. */
  consecutiveFailures: number;
  /** The last of those requests' failure. */
  cause: unknown;
}

/**
 * Thrown by packages/api-client's ResilientFetchService once the API has
 * stayed unreachable for several requests in a row, each of which used all
 * its retries, and for every request after that. An import run stops on it
 * instead of recording it as one failed record.
 *
 * It lives here rather than in packages/api-client because
 * packages/import-shared must recognise it, and that two-sided package may
 * only depend on packages allowed on both sides of the client/server
 * boundary.
 */
export class ApiUnreachableError extends Error {
  override readonly name = 'ApiUnreachableError';
  readonly consecutiveFailures: number;

  constructor({ consecutiveFailures, cause }: ApiUnreachableErrorOptions) {
    super(
      `The API could not be reached after ${consecutiveFailures} consecutive requests that had used all their retries`,
      { cause },
    );
    this.consecutiveFailures = consecutiveFailures;
  }
}
