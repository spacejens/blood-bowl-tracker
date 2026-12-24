import type { CompetitionType } from '@blood-bowl-tracker/domain-enums';
import {
  CompetitionTypeService,
  MatchDateRangeService,
} from '@blood-bowl-tracker/import-shared';
import { Injectable } from '@nestjs/common';

/** A competition's type and dates, derived from its matches' dates. */
export interface TpCompetitionSpan {
  type: CompetitionType;
  /** ISO `YYYY-MM-DD` of the earliest match. */
  startDate: string;
  /** ISO `YYYY-MM-DD` of the latest match. */
  endDate: string;
}

/**
 * Derives a TP competition's type and start/end dates from its match dates.
 * The date arithmetic and the cup/season threshold are
 * packages/import-shared's, the ones tools/import-bbl uses too.
 */
@Injectable()
export class TpCompetitionSpanService {
  constructor(
    private readonly competitionType: CompetitionTypeService,
    private readonly dateRange: MatchDateRangeService,
  ) {}

  /** Undefined when there is no date to derive from. */
  derive(dates: Date[]): TpCompetitionSpan | undefined {
    if (dates.length === 0) {
      return undefined;
    }
    const { earliestDate, latestDate, spanDays } =
      this.dateRange.computeRange(dates);
    return {
      type: this.competitionType.fromSpanDays(spanDays),
      startDate: earliestDate.toISOString().slice(0, 10),
      endDate: latestDate.toISOString().slice(0, 10),
    };
  }
}
