import { z } from 'zod';

const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/v;

/**
 * An ISO `YYYY-MM-DD` string that is a real calendar day: 2021-02-30, which
 * `Date` would roll over into March, is rejected. Every failure carries
 * `message`. The pattern check aborts, so a malformed value reports it once.
 */
export const isoDateSchema = (message: string): z.ZodString =>
  z
    .string({ error: message })
    .regex(ISO_DATE_PATTERN, { error: message, abort: true })
    .refine((value) => {
      const date = new Date(`${value}T00:00:00.000Z`);
      return (
        !Number.isNaN(date.getTime()) &&
        date.toISOString().slice(0, 10) === value
      );
    }, message);
