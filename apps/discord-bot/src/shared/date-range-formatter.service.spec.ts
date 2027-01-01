import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { DateRangeFormatterService } from './date-range-formatter.service';

describe('DateRangeFormatterService', () => {
  let service: DateRangeFormatterService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [DateRangeFormatterService],
    }).compile();
    service = moduleRef.get(DateRangeFormatterService);
  });

  describe('format', () => {
    it('renders a competition that has not started (null start date) as "not started"', () => {
      expect(service.format(null, null)).toBe('not started');
    });

    it('renders "not started" for a null start date even when an end date is set', () => {
      expect(service.format(null, '2024-03-16')).toBe('not started');
    });

    it('renders a multi-day range as "start – end"', () => {
      expect(service.format('2021-09-01', '2023-06-10')).toBe(
        '2021-09-01 – 2023-06-10',
      );
    });

    it('renders an ongoing range (null end date) as "start – present"', () => {
      expect(service.format('2021-09-01', null)).toBe('2021-09-01 – present');
    });

    it('renders a single-day range as just the start date, with no dash', () => {
      expect(service.format('2024-03-16', '2024-03-16')).toBe('2024-03-16');
    });

    it('does not collapse two different dates that merely share a prefix', () => {
      expect(service.format('2024-03-16', '2024-03-17')).toBe(
        '2024-03-16 – 2024-03-17',
      );
    });
  });

  it.each([
    ['2019-05-01', '2026-02-03', '2019–2026'],
    ['2025-01-01', '2025-12-31', '2025'],
    ['2019-05-01', null, '2019–present'],
  ])('formats the years of %s to %s as %s', (startDate, endDate, expected) => {
    expect(service.formatYears(startDate, endDate)).toBe(expected);
  });

  describe('formatNamed', () => {
    it('names an unstarted competition as "<name> (not started)"', () => {
      expect(service.formatNamed('Season 31', null, null)).toBe(
        'Season 31 (not started)',
      );
    });

    it('names a closed range as "<name> (<start> – <end>)"', () => {
      expect(service.formatNamed('BB2016', '2016-01-01', '2019-12-31')).toBe(
        'BB2016 (2016-01-01 – 2019-12-31)',
      );
    });

    it('names an ongoing range (null end date) as "<name> (<start> – present)"', () => {
      expect(service.formatNamed('BB2020', '2020-01-01', null)).toBe(
        'BB2020 (2020-01-01 – present)',
      );
    });

    it('names a single-day range as "<name> (<date>)", with no dash', () => {
      expect(
        service.formatNamed('Chaos Cup 24', '2024-03-16', '2024-03-16'),
      ).toBe('Chaos Cup 24 (2024-03-16)');
    });
  });
});
