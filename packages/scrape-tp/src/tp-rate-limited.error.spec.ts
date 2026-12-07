import { describe, expect, it } from 'vitest';

import { TpBlockedError } from './tp-blocked.error';
import { TpRateLimitedError } from './tp-rate-limited.error';

describe('TpRateLimitedError', () => {
  const retryAt = new Date('2026-09-29T12:10:00.000Z');

  it('is a TpBlockedError, so every caller handling a block handles it the same way', () => {
    expect(new TpRateLimitedError(retryAt)).toBeInstanceOf(TpBlockedError);
  });

  it('carries when TP may next be contacted', () => {
    expect(new TpRateLimitedError(retryAt).retryAt).toBe(retryAt);
  });

  it('was answered by TP itself, with HTTP 429', () => {
    const error = new TpRateLimitedError(retryAt);

    expect(error.answeredByTp).toBe(true);
    expect(error.httpStatus).toBe(429);
  });

  it('says TP kept rate-limiting the request and until when', () => {
    const error = new TpRateLimitedError(retryAt);

    expect(error.name).toBe('TpRateLimitedError');
    expect(error.message).toBe(
      'TP kept answering HTTP 429 Too Many Requests, so the request was given up; no request is sent to TP before 2026-09-29T12:10:00.000Z',
    );
  });
});
