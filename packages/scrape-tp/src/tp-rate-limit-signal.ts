/**
 * Thrown from inside a request's turn when TP answered 429, for
 * `TpGateService` to catch: it pauses every request and repeats this one.
 * Internal to scrape-tp; a caller only ever sees `TpRateLimitedError`.
 */
export class TpRateLimitSignal extends Error {
  /** The response's `Retry-After` header, if it had one. */
  readonly retryAfter: string | null;

  constructor(retryAfter: string | null) {
    super('TP answered HTTP 429 Too Many Requests');
    this.name = 'TpRateLimitSignal';
    this.retryAfter = retryAfter;
  }
}
