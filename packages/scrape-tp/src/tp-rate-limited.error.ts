import { TpBlockedError } from './tp-blocked.error';

/**
 * TP answered one request with 429 Too Many Requests six times in a row,
 * each after a pause, so the request was given up. A `TpBlockedError`, so a
 * caller that stops and reports on a block does the same for it: no request
 * is sent to TP before `retryAt`, the end of the last pause.
 */
export class TpRateLimitedError extends TpBlockedError {
  constructor(retryAt: Date) {
    super(retryAt);
    this.name = 'TpRateLimitedError';
    this.message = `TP kept answering HTTP 429 Too Many Requests, so the request was given up; no request is sent to TP before ${retryAt.toISOString()}`;
  }

  /** The HTTP status TP answered with: 429. */
  override get httpStatus(): number {
    return 429;
  }
}
