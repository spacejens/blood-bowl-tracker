import { Injectable } from '@nestjs/common';

/**
 * Renders an entity's date span for Discord embeds: `2021-09-01 – 2023-06-10`
 * for a closed range, `2021-09-01 – present` for an ongoing one (`endDate`
 * null), and a bare `2024-03-16` when the range is a single day (a one-day
 * cup), or `not started` when the start date is null (a competition announced
 * before its first match). Shared by every renderer that shows a date span
 * (era, competition, coach and team) so the three cases are decided in
 * exactly one place. Dates are already ISO `YYYY-MM-DD` strings coming out of
 * drizzle's `date` columns, so no parsing is involved.
 */
@Injectable()
export class DateRangeFormatterService {
  format(startDate: string | null, endDate: string | null): string {
    if (startDate === null) {
      return 'not started';
    }
    if (endDate === null) {
      return `${startDate} – present`;
    }
    if (endDate === startDate) {
      return startDate;
    }
    return `${startDate} – ${endDate}`;
  }

  /**
   * The years of a date span, for places too narrow for full dates:
   * `2019–2026`, `2025` when both dates are in that year, or `2019–present`
   * when there is no end date.
   */
  formatYears(startDate: string, endDate: string | null): string {
    const startYear = startDate.slice(0, 4);
    const endYear = endDate === null ? 'present' : endDate.slice(0, 4);
    return startYear === endYear ? startYear : `${startYear}–${endYear}`;
  }

  /**
   * Renders a named entity together with its date span, e.g.
   * `Season 5 (2020-01-01 – 2023-12-31)`. Shared by every renderer that shows
   * an era or competition name alongside its dates, so the `<name> (<range>)`
   * shape is decided in exactly one place.
   */
  formatNamed(
    name: string,
    startDate: string | null,
    endDate: string | null,
  ): string {
    return `${name} (${this.format(startDate, endDate)})`;
  }
}
