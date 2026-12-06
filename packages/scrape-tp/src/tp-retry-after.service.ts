import { Injectable } from '@nestjs/common';

/** The longest pause a `Retry-After` header is followed for. */
const MAX_PAUSE_MS = 30 * 60_000;

/**
 * Reads the `Retry-After` header of a 429 response: delta-seconds or an
 * HTTP date. Pure: no I/O, no state.
 */
@Injectable()
export class TpRetryAfterService {
  /**
   * The pause, in ms from `now`, the header asks for, at most 30 minutes.
   * Undefined when the header is absent, unreadable or asks for no pause
   * (zero seconds, or a date not in the future): the caller then picks its
   * own pause.
   */
  pauseMs(header: string | null, now: number): number | undefined {
    if (header === null) {
      return undefined;
    }
    const value = header.trim();
    const ms = /^\d+$/.test(value)
      ? Number(value) * 1000
      : Date.parse(value) - now;
    if (!Number.isFinite(ms) || ms <= 0) {
      return undefined;
    }
    return Math.min(ms, MAX_PAUSE_MS);
  }
}
