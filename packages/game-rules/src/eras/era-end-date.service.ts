import { Injectable } from '@nestjs/common';

/**
 * What an era's end date means, in one place. `eras.end_date` is the era's
 * last day, inclusive, as an ISO `YYYY-MM-DD` string; `null` means the era
 * is still running. Days are UTC calendar days. Fixed-width ISO day strings
 * compare chronologically as plain strings.
 */
@Injectable()
export class EraEndDateService {
  /** The ISO `YYYY-MM-DD` UTC day an instant falls on. */
  isoDayOf(instant: Date): string {
    return instant.toISOString().slice(0, 10);
  }

  /**
   * Whether an era with this end date is over at `now`: only once its last
   * day is strictly before today's UTC day. An era ending today, or on a day
   * still ahead, is running; an ongoing era never ends.
   */
  hasEnded(endDate: string | null, now: Date): boolean {
    return endDate !== null && endDate < this.isoDayOf(now);
  }

  /** Whether `day` lies between the era's start and last day, both inclusive. */
  containsDay(
    era: { startDate: string; endDate: string | null },
    day: string,
  ): boolean {
    return day >= era.startDate && (era.endDate === null || day <= era.endDate);
  }

  /** The instant an era is over: 00:00 UTC on the day after its last day. */
  endInstant(endDate: string): Date {
    const instant = new Date(`${endDate}T00:00:00.000Z`);
    instant.setUTCDate(instant.getUTCDate() + 1);
    return instant;
  }
}
