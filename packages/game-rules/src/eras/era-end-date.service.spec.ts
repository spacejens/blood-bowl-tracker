import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { EraEndDateService } from './era-end-date.service';

const NOW = new Date('2026-10-27T23:59:59.000Z');

describe('EraEndDateService', () => {
  let service: EraEndDateService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [EraEndDateService],
    }).compile();
    service = moduleRef.get(EraEndDateService);
  });

  describe('isoDayOf', () => {
    it('is the UTC calendar day of the instant', () => {
      expect(service.isoDayOf(new Date('2026-10-27T00:00:00.000Z'))).toBe(
        '2026-10-27',
      );
      expect(service.isoDayOf(NOW)).toBe('2026-10-27');
    });
  });

  describe('hasEnded', () => {
    it('is false for an ongoing era', () => {
      expect(service.hasEnded(null, NOW)).toBe(false);
    });

    it('is false on the era’s last day', () => {
      expect(service.hasEnded('2026-10-27', NOW)).toBe(false);
    });

    it('is false for an end date still ahead', () => {
      expect(service.hasEnded('2026-10-28', NOW)).toBe(false);
    });

    it('is true from the day after the last day', () => {
      expect(service.hasEnded('2026-10-26', NOW)).toBe(true);
    });
  });

  describe('containsDay', () => {
    const era = { startDate: '2021-09-01', endDate: '2023-06-14' };

    it.each([
      ['the day before the start', '2021-08-31', false],
      ['the start day', '2021-09-01', true],
      ['a day inside', '2022-05-05', true],
      ['the last day', '2023-06-14', true],
      ['the day after the last day', '2023-06-15', false],
    ])('%s: %s → %s', (_label, day, expected) => {
      expect(service.containsDay(era, day)).toBe(expected);
    });

    it('has no upper bound for an ongoing era', () => {
      expect(
        service.containsDay(
          { startDate: '2026-01-01', endDate: null },
          '2099-01-01',
        ),
      ).toBe(true);
    });
  });

  describe('endInstant', () => {
    it('is 00:00 UTC on the day after the last day', () => {
      expect(service.endInstant('2024-06-30')).toEqual(
        new Date('2024-07-01T00:00:00.000Z'),
      );
    });

    it('rolls over a month and a year end', () => {
      expect(service.endInstant('2025-12-31')).toEqual(
        new Date('2026-01-01T00:00:00.000Z'),
      );
    });

    it('handles a leap day', () => {
      expect(service.endInstant('2024-02-28')).toEqual(
        new Date('2024-02-29T00:00:00.000Z'),
      );
    });
  });
});
