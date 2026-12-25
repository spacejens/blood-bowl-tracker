import { ApiUnreachableError } from '@blood-bowl-tracker/api-contract';
import { Injectable } from '@nestjs/common';

/**
 * Each individual attempt is abandoned after this long. Generous rather than
 * tight: `matches`/`matchEvents` upserts arrive in chunks of up to 500 (see
 * `packages/import`'s `DEFAULT_BATCH_CHUNK_SIZE`), and the
 * server processes a batch's items sequentially (`UpsertHandlerService.
 * runBatch`), so this has to comfortably outlast the slowest such chunk —
 * catching a genuinely stalled connection is still the point, not shaving
 * seconds off a healthy one.
 */
const REQUEST_TIMEOUT_MS = 180_000;

/** Retries after the first attempt, so 6 total attempts. */
const MAX_RETRIES = 5;

/** Backoff before the first retry; doubles for each subsequent retry. */
const INITIAL_RETRY_DELAY_MS = 1_000;

// Only the gateway/infrastructure statuses a Fly machine restart or an
// overloaded upstream actually produces — the api-server never returns
// them itself. A bare 500 means the server ran and threw (an unclassified
// application fault — see UpsertHandlerService's "anything else propagates
// untouched"), which every retry would reproduce identically: since
// packages/import continues past a failed record rather than aborting the
// run, retrying every 500 would turn one systematic server-side fault into
// a multi-hour stall across an entire import instead of a fast, loud
// failure. 2xx, 3xx and 4xx (a record the API rejected as bad or
// incomplete) are likewise settled answers; retrying them would just loop
// on the same outcome.
const RETRYABLE_STATUSES = new Set([502, 503, 504]);

/**
 * How many requests in a row may use all their retries without the API
 * answering before the API counts as unreachable. One such request can be a
 * blip; several in a row, each spending about half a minute on backoff, mean
 * the API is down and every further request would only wait the same way.
 */
const MAX_CONSECUTIVE_EXHAUSTED_REQUESTS = 3;

/**
 * The `init` oRPC hands its `fetch` option (`{ redirect: 'manual' }`).
 */
export interface ResilientFetchInit {
  redirect?: Request['redirect'];
}

/**
 * `fetch` for oRPC's `RPCLink`, bounding each attempt with a timeout and
 * retrying transport-level failures with exponential backoff. What the
 * imports send through this client (upserts, syncs and the like) is safe to
 * repeat, so a request can be retried. `ApiClientModule` injects this service
 * into its `API_CLIENT` factory and hands `fetch` to `createApiClient`.
 *
 * It also stops an import against an API that is down: once
 * MAX_CONSECUTIVE_EXHAUSTED_REQUESTS requests in a row have used all their
 * retries without the API answering, it throws ApiUnreachableError, and from
 * then on fails every request at once with that same error. Any answer from
 * the API (including a 4xx or a bare 500) starts the count again.
 */
@Injectable()
export class ResilientFetchService {
  /** Requests in a row that used all their retries without an answer. */
  private consecutiveExhausted = 0;

  /** Set once the API counts as unreachable; every later request fails with it. */
  private unreachable: ApiUnreachableError | undefined;

  async fetch(request: Request, init: ResilientFetchInit): Promise<Response> {
    if (this.unreachable !== undefined) {
      throw this.unreachable;
    }
    let response: Response;
    try {
      response = await this.fetchWithRetries(request, init);
    } catch (error) {
      // A caller abort says nothing about whether the API is reachable.
      if (request.signal.aborted) {
        throw error;
      }
      throw this.countExhausted(error);
    }
    if (!this.isRetryableStatus(response.status)) {
      this.consecutiveExhausted = 0;
      return response;
    }
    // Every attempt got a gateway status: the proxy in front of the API
    // answered, the API behind it did not.
    const failure = this.countExhausted(
      new Error(`the API answered HTTP ${response.status} on every attempt`),
    );
    if (failure instanceof ApiUnreachableError) {
      await response.body?.cancel().catch(() => undefined);
      throw failure;
    }
    return response;
  }

  /**
   * Counts one more request that used all its retries, and answers the error
   * to throw for it: `cause` itself, or ApiUnreachableError once the count
   * reaches MAX_CONSECUTIVE_EXHAUSTED_REQUESTS. Once the API counts as
   * unreachable it counts nothing more and answers the stored error.
   */
  private countExhausted(cause: unknown): unknown {
    // Requests already in flight when the breaker trips can still exhaust
    // afterwards, even when another in-flight request has since succeeded and
    // restarted the count. They all surface the first error, so the run
    // reports the count and cause from the moment the API was declared
    // unreachable.
    if (this.unreachable !== undefined) {
      return this.unreachable;
    }
    this.consecutiveExhausted += 1;
    if (this.consecutiveExhausted < MAX_CONSECUTIVE_EXHAUSTED_REQUESTS) {
      return cause;
    }
    this.unreachable = new ApiUnreachableError({
      consecutiveFailures: this.consecutiveExhausted,
      cause,
    });
    return this.unreachable;
  }

  private async fetchWithRetries(
    request: Request,
    init: ResilientFetchInit,
  ): Promise<Response> {
    for (let attempt = 0; ; attempt++) {
      const isLastAttempt = attempt === MAX_RETRIES;
      try {
        // A Request body can only be consumed once, so each attempt gets its
        // own clone. The caller's own signal is preserved alongside ours, so
        // an externally aborted call ends the retry loop instead of being
        // retried through the full backoff schedule.
        const response = await globalThis.fetch(request.clone(), {
          ...init,
          signal: AbortSignal.any([
            request.signal,
            AbortSignal.timeout(REQUEST_TIMEOUT_MS),
          ]),
        });
        if (!this.isRetryableStatus(response.status) || isLastAttempt) {
          return response;
        }
        // Discarding a retried response without draining its body would pin
        // the underlying connection until GC reclaims it; across a long
        // import with many retried calls that adds up to real socket leakage.
        // Best-effort: a stream that's already errored can reject cancel()
        // too, and that's not itself a reason to treat this attempt as failed.
        await response.body?.cancel().catch(() => undefined);
      } catch (error) {
        // A thrown fetch is a network failure, a connection reset, or our own
        // timeout abort — all worth another attempt, until they are not. A
        // caller-initiated abort is different: retrying it would just burn
        // through the whole backoff schedule before rethrowing regardless.
        if (isLastAttempt || request.signal.aborted) {
          throw error;
        }
      }
      // Reached only on a retryable outcome that isn't the last attempt, so a
      // caller abort here hasn't already been thrown above — check once more
      // before committing to a whole backoff delay.
      if (request.signal.aborted) {
        throw request.signal.reason;
      }
      await this.wait(INITIAL_RETRY_DELAY_MS * 2 ** attempt, request.signal);
      // wait() also settles early when the signal aborts mid-delay, rather
      // than only on a full timeout — recheck immediately so that case stops
      // here too, instead of spending one more fetch attempt on a request
      // that's already been cancelled.
      if (request.signal.aborted) {
        throw request.signal.reason;
      }
    }
  }

  private isRetryableStatus(status: number): boolean {
    return RETRYABLE_STATUSES.has(status);
  }

  // Abort-aware: a caller cancelling mid-backoff shouldn't have to wait out
  // the rest of a delay that can run up to 16 seconds before the loop even
  // checks the signal again.
  private wait(milliseconds: number, signal: AbortSignal): Promise<void> {
    return new Promise((resolve) => {
      const timer = setTimeout(resolve, milliseconds);
      signal.addEventListener(
        'abort',
        () => {
          clearTimeout(timer);
          resolve();
        },
        { once: true },
      );
    });
  }
}
