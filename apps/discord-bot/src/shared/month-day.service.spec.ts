import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mock } from 'vitest-mock-extended';

import { ClockService } from './clock.service';
import { MonthDayService } from './month-day.service';

describe('MonthDayService', () => {
  let service: MonthDayService;
  let clock: ReturnType<typeof mock<ClockService>>;

  beforeEach(async () => {
    clock = mock<ClockService>();
    const moduleRef = await Test.createTestingModule({
      providers: [MonthDayService, { provide: ClockService, useValue: clock }],
    }).compile();
    service = moduleRef.get(MonthDayService);
  });

  describe('parse', () => {
    it('parses a valid MM-DD string', () => {
      const result = service.parse('06-01');

      expect(result).toEqual({ month: 6, day: 1 });
    });

    it('accepts February 29 as a valid calendar date', () => {
      const result = service.parse('02-29');

      expect(result).toEqual({ month: 2, day: 29 });
    });

    it.each<[string, { month: number; day: number }]>([
      ['01-01', { month: 1, day: 1 }],
      ['12-31', { month: 12, day: 31 }],
    ])('accepts the boundary date "%s"', (input, expected) => {
      expect(service.parse(input)).toEqual(expected);
    });

    it.each([
      '02-30', // invalid day for February
      '04-31', // April has 30 days
      '13-01', // month 13 does not exist
      '00-10', // month 0 does not exist
      '01-00', // day 0 does not exist
      '1-1', // wrong format (single digits)
      '2024-06-01', // wrong format (YYYY-MM-DD)
      'june-01', // wrong format (text month)
      '06-011', // trailing characters
      '06-01x', // trailing text
      '', // empty string
    ])('rejects invalid input "%s"', (input: string) => {
      const result = service.parse(input);

      expect(result).toBeUndefined();
    });
  });

  describe('today', () => {
    it('reads today from the clock using UTC accessors, not local ones', () => {
      // CI (GitHub Actions ubuntu-latest) already runs with TZ=UTC, and this
      // repo's Vitest config does not pin any other timezone, so on the
      // machine this test runs on, getMonth()/getDate() return the same
      // values as getUTCMonth()/getUTCDate() for a Date.UTC-based fixture.
      // Asserting only the returned value would therefore also pass with
      // local-time accessors. Spying on which Date accessor is invoked is
      // what makes this test fail if the service reads local time,
      // regardless of the ambient timezone.
      const now = new Date(Date.UTC(2024, 1, 29, 23, 30));
      clock.now.mockReturnValue(now);
      const getMonth = vi.spyOn(now, 'getMonth');
      const getDate = vi.spyOn(now, 'getDate');
      const getUTCMonth = vi.spyOn(now, 'getUTCMonth');
      const getUTCDate = vi.spyOn(now, 'getUTCDate');

      const result = service.today();

      expect(getMonth).not.toHaveBeenCalled();
      expect(getDate).not.toHaveBeenCalled();
      expect(getUTCMonth).toHaveBeenCalled();
      expect(getUTCMonth).toHaveReturnedWith(1);
      expect(getUTCDate).toHaveBeenCalled();
      expect(getUTCDate).toHaveReturnedWith(29);
      expect(result).toEqual({ month: 2, day: 29 });
    });
  });

  describe('format', () => {
    it('formats a month-day pair as English text', () => {
      const result = service.format({ month: 2, day: 29 });

      expect(result).toBe('February 29');
    });

    it.each([
      [1, 'January'],
      [2, 'February'],
      [3, 'March'],
      [4, 'April'],
      [5, 'May'],
      [6, 'June'],
      [7, 'July'],
      [8, 'August'],
      [9, 'September'],
      [10, 'October'],
      [11, 'November'],
      [12, 'December'],
    ])('names month %i as %s', (month: number, name: string) => {
      expect(service.format({ month, day: 1 })).toBe(`${name} 1`);
    });

    it('formats another month-day pair', () => {
      const result = service.format({ month: 12, day: 3 });

      expect(result).toBe('December 3');
    });

    it.each([0, 13])('throws for month %i, which does not exist', (month) => {
      expect(() => service.format({ month, day: 1 })).toThrow(
        `No month has the number ${month}`,
      );
    });
  });
});
