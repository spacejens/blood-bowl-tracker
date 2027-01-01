/**
 * Raised when a handler whose reply was auto-deferred did not finish within
 * the time limit (see `AutoDeferralService`). The user is then told so, and
 * what the handler still returns is discarded.
 */
export class ReplyTimeLimitError extends Error {
  constructor() {
    super('The handler did not finish within the reply time limit');
    this.name = 'ReplyTimeLimitError';
  }
}
