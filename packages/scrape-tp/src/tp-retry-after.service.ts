import { Injectable } from '@nestjs/common';

/** The longest pause a `Retry-After` header is followed for. */
const MAX_PAUSE_MS = 30 * 60_000;

/** Delay-seconds: a non-negative integer. */
const DELAY_SECONDS = /^\d+$/v;

/**
 * An HTTP-date in the IMF-fixdate form, such as
 * `Wed, 21 Oct 2026 07:28:00 GMT`: the only date form read. Checked before
 * `Date.parse`, which would otherwise read almost anything, such as `-3600`
 * or `9999.5`, as some far-off date.
 */
const IMF_FIXDATE =
  /^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun), \d{2} (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{4} \d{2}:\d{2}:\d{2} GMT$/v;

/**
 * Reads the `Retry-After` header of a 429 response: delay-seconds or an
 * HTTP-date in the IMF-fixdate form. Pure: no I/O, no state.
 */
@Injectable()
export class TpRetryAfterService {
  /**
   * The pause, in ms from `now`, the header asks for, at most 30 minutes.
   * Undefined when the header is absent, in any other form (another date
   * form, negative or fractional seconds, blank) or asks for no pause (zero
   * seconds, or a date not in the future): the caller then picks its own
   * pause.
   */
  pauseMs(header: string | null, now: number): number | undefined {
    if (header === null) {
      return undefined;
    }
    const value = header.trim();
    let ms: number;
    if (DELAY_SECONDS.test(value)) {
      ms = Number(value) * 1000;
    } else if (IMF_FIXDATE.test(value)) {
      ms = Date.parse(value) - now;
    } else {
      return undefined;
    }
    if (!Number.isFinite(ms) || ms <= 0) {
      return undefined;
    }
    return Math.min(ms, MAX_PAUSE_MS);
  }
}
