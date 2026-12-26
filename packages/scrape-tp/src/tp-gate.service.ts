import { Injectable, Logger } from '@nestjs/common';

import { TpBlockedError } from './tp-blocked.error';
import { TpRateLimitSignal } from './tp-rate-limit-signal';
import { TpRateLimitedError } from './tp-rate-limited.error';
import { TpRetryAfterService } from './tp-retry-after.service';

/** Bounds of the random gap before a request that starts a new page load. */
const MIN_PAGE_GAP_MS = 5_000;
const MAX_PAGE_GAP_MS = 12_000;

const MAX_BACKOFF_MS = 60 * 60_000;

/**
 * How long TP is left alone after the first, second and third 403 in a row;
 * every further one repeats the last value.
 */
const BACKOFF_MS: readonly number[] = [5 * 60_000, 15 * 60_000, MAX_BACKOFF_MS];

const MAX_RATE_LIMIT_PAUSE_MS = 10 * 60_000;

/**
 * How long every request waits after the first, second, third and fourth
 * 429 in a row when the response has no usable `Retry-After`; every further
 * one repeats the last value.
 */
const RATE_LIMIT_PAUSE_MS: readonly number[] = [
  1 * 60_000,
  2 * 60_000,
  5 * 60_000,
  MAX_RATE_LIMIT_PAUSE_MS,
];

/** A request TP answers 429 this many times in a row is given up. */
const MAX_RATE_LIMITS_PER_REQUEST = 6;

/**
 * The one gate every request to TP in the process passes through, whichever
 * session makes it. A singleton, so independent imports running side by side
 * never burst TP in parallel:
 *
 * - **Queue.** Requests run one at a time, in the order they were handed in.
 * - **Pacing.** Pacing follows page loads, told apart by referer. A request
 *   with the same referer as the previous request (another API call of the
 *   same page load) runs at once. Any other, including one without a
 *   referer, waits until a random 5–12 s have passed since the previous
 *   request finished; time already spent counts. Only the first request the
 *   process makes is not delayed.
 * - **Back-off.** After {@link block} (TP answered 403), every request fails
 *   at once with {@link TpBlockedError} (its `answeredByTp` false), without
 *   being run, until the back-off ends. The back-off grows with each block
 *   in a row and {@link succeeded} resets it.
 * - **Rate limit.** When a request is answered 429 (its turn throws
 *   {@link rateLimited}'s signal), every request waits: nothing is sent
 *   until the pause ends, for as long as `Retry-After` says (at most 30
 *   min) or else 1, 2, 5, then 10 min for each further 429 in a row. Then
 *   the same request runs again, still in its turn, with no page gap. On
 *   the sixth 429 in a row for one request it is given up with
 *   {@link TpRateLimitedError}; requests behind it still wait out that
 *   pause. {@link succeeded} resets the count. A 429 never counts as a block.
 */
@Injectable()
export class TpGateService {
  private readonly logger = new Logger(TpGateService.name);
  private tail: Promise<unknown> = Promise.resolve();
  private lastRequestAt: number | undefined;
  private lastReferer: string | undefined;
  private blockedUntil: number | undefined;
  private blocksInARow = 0;
  private pausedUntil: number | undefined;
  private rateLimitsInARow = 0;

  constructor(private readonly retryAfter: TpRetryAfterService) {}

  /**
   * Runs `request` in its turn, once it is paced, and settles with its
   * outcome. `referer` is the frontend page the request belongs to: what
   * pacing tells page loads apart by. Rejects with {@link TpBlockedError},
   * without running it, while a back-off is in force. Waits, without
   * rejecting, while a 429 pause is in force; rejects with
   * {@link TpRateLimitedError} when TP answered this request 429 six times in
   * a row. One request failing never stops the queue.
   */
  run<T>(request: () => Promise<T>, referer?: string): Promise<T> {
    const turn = this.tail.then(() => this.take(request, referer));
    this.tail = turn.catch(() => undefined);
    return turn;
  }

  /**
   * Records that TP answered 403: starts (or extends) the back-off, logs a
   * warning saying until when, and returns the error for the caller to throw.
   */
  block(): TpBlockedError {
    const backoff = BACKOFF_MS[this.blocksInARow] ?? MAX_BACKOFF_MS;
    this.blocksInARow += 1;
    this.blockedUntil = Date.now() + backoff;
    const error = new TpBlockedError(new Date(this.blockedUntil));
    this.logger.warn(
      `TP answered HTTP ${error.httpStatus} and is blocking requests; TP may next be tried after ${error.retryAt.toISOString()}`,
    );
    return error;
  }

  /**
   * The signal a request's turn throws when TP answered 429, carrying the
   * response's `Retry-After` header. The gate catches it, pauses every
   * request and runs the request again.
   */
  rateLimited(retryAfter: string | null): TpRateLimitSignal {
    return new TpRateLimitSignal(retryAfter);
  }

  /**
   * Records a successful response: the next block backs off, and the next
   * 429 pauses, from the start.
   */
  succeeded(): void {
    this.blocksInARow = 0;
    this.rateLimitsInARow = 0;
  }

  private async take<T>(
    request: () => Promise<T>,
    referer: string | undefined,
  ): Promise<T> {
    await this.waitOutPause();
    if (this.blockedUntil !== undefined && Date.now() < this.blockedUntil) {
      throw new TpBlockedError(new Date(this.blockedUntil), {
        answeredByTp: false,
      });
    }
    await this.waitForPacing(referer);
    for (let rateLimits = 1; ; rateLimits++) {
      try {
        return await this.attempt(request, referer);
      } catch (error) {
        if (!(error instanceof TpRateLimitSignal)) {
          throw error;
        }
        const pausedUntil = this.pause(error.retryAfter);
        if (rateLimits >= MAX_RATE_LIMITS_PER_REQUEST) {
          throw new TpRateLimitedError(new Date(pausedUntil));
        }
        await this.waitOutPause();
      }
    }
  }

  private async attempt<T>(
    request: () => Promise<T>,
    referer: string | undefined,
  ): Promise<T> {
    try {
      return await request();
    } finally {
      this.lastRequestAt = Date.now();
      this.lastReferer = referer;
    }
  }

  /** Starts the pause for a 429 and returns when it ends. */
  private pause(retryAfter: string | null): number {
    const now = Date.now();
    const pauseMs =
      this.retryAfter.pauseMs(retryAfter, now) ??
      RATE_LIMIT_PAUSE_MS[this.rateLimitsInARow] ??
      MAX_RATE_LIMIT_PAUSE_MS;
    this.rateLimitsInARow += 1;
    this.pausedUntil = now + pauseMs;
    this.logger.warn(
      `TP answered HTTP 429 Too Many Requests; pausing every request to TP for ${Math.ceil(pauseMs / 1000)} s, until ${new Date(this.pausedUntil).toISOString()}`,
    );
    return this.pausedUntil;
  }

  private async waitOutPause(): Promise<void> {
    if (this.pausedUntil === undefined) {
      return;
    }
    await this.sleep(this.pausedUntil - Date.now());
  }

  private async waitForPacing(referer: string | undefined): Promise<void> {
    if (this.lastRequestAt === undefined) {
      return;
    }
    if (referer !== undefined && referer === this.lastReferer) {
      return;
    }
    const gap =
      MIN_PAGE_GAP_MS + Math.random() * (MAX_PAGE_GAP_MS - MIN_PAGE_GAP_MS);
    await this.sleep(this.lastRequestAt + gap - Date.now());
  }

  /** Resolves after `ms`, or at once when `ms` is not positive. */
  private async sleep(ms: number): Promise<void> {
    if (ms > 0) {
      await new Promise<void>((resolve) => setTimeout(resolve, ms));
    }
  }
}
