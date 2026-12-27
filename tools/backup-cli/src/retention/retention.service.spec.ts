import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import type { StoredBackup } from '../storage/stored-backup';
import type { RetentionPolicy } from './retention.service';
import { RetentionService } from './retention.service';

// A Tuesday: the current week starts Monday 2026-10-12.
const NOW = new Date('2026-10-13T03:17:00.000Z');

function backup(key: string, lastModified: string): StoredBackup {
  return { key, sizeBytes: 1, lastModified };
}

/** The daily-only policy unless overridden: both calendar tiers off. */
function policy(overrides: Partial<RetentionPolicy> = {}): RetentionPolicy {
  return {
    now: NOW,
    retentionDays: 30,
    retentionWeeks: 0,
    retentionMonths: 0,
    ...overrides,
  };
}

describe('RetentionService', () => {
  let service: RetentionService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [RetentionService],
    }).compile();
    service = moduleRef.get(RetentionService);
  });

  describe('daily window', () => {
    it('selects nothing from an empty list', () => {
      expect(service.selectExpired([], policy())).toEqual([]);
    });

    it('selects backups older than the window and keeps the rest', () => {
      const fresh = backup('fresh', '2026-10-12T03:17:00.000Z');
      const old = backup('old', '2026-09-01T03:17:00.000Z');

      expect(service.selectExpired([fresh, old], policy())).toEqual([old]);
    });

    it('keeps a backup exactly at the window boundary', () => {
      const newest = backup('newest', '2026-10-13T03:00:00.000Z');
      const boundary = backup('boundary', '2026-09-13T03:17:00.000Z');

      expect(service.selectExpired([newest, boundary], policy())).toEqual([]);
    });

    it('never selects the newest backup, even when every backup is past the window', () => {
      const a = backup('a', '2025-01-01T00:00:00.000Z');
      const b = backup('b', '2025-02-01T00:00:00.000Z');
      const c = backup('c', '2025-03-01T00:00:00.000Z');

      // Deliberately not in newest-first order.
      expect(service.selectExpired([a, c, b], policy())).toEqual([a, b]);
    });

    it('keeps a single backup even when it is past the window', () => {
      const only = backup('only', '2025-01-01T00:00:00.000Z');

      expect(service.selectExpired([only], policy())).toEqual([]);
    });

    it('selects nothing when now is earlier than every backup', () => {
      const a = backup('a', '2026-11-01T00:00:00.000Z');
      const b = backup('b', '2026-11-02T00:00:00.000Z');

      expect(service.selectExpired([a, b], policy())).toEqual([]);
    });

    it('keeps one of several backups with equal timestamps', () => {
      const a = backup('a', '2025-01-01T00:00:00.000Z');
      const b = backup('b', '2025-01-01T00:00:00.000Z');

      expect(service.selectExpired([a, b], policy())).toEqual([b]);
    });

    it('throws naming the key when the first timestamp is unparseable', () => {
      const bad = backup('bad-key', 'not a date');
      const a = backup('a', '2025-01-01T00:00:00.000Z');
      const b = backup('b', '2025-02-01T00:00:00.000Z');

      expect(() => service.selectExpired([bad, a, b], policy())).toThrow(
        /bad-key.*unparseable/v,
      );
    });

    it('throws naming the key when a later timestamp is unparseable', () => {
      const a = backup('a', '2025-01-01T00:00:00.000Z');
      const bad = backup('later-bad-key', '');

      expect(() => service.selectExpired([a, bad], policy())).toThrow(
        /later-bad-key.*unparseable/v,
      );
    });

    it('throws when retentionDays is not a finite number', () => {
      const a = backup('a', '2025-01-01T00:00:00.000Z');

      expect(() =>
        service.selectExpired([a], policy({ retentionDays: Number.NaN })),
      ).toThrow(/retentionDays/v);
    });
  });

  describe('weekly tier', () => {
    const newest = backup('newest', '2026-10-13T01:00:00.000Z');
    const weekOneEarly = backup('week-1-early', '2026-10-06T03:17:00.000Z');
    const weekOneLast = backup('week-1-last', '2026-10-11T03:17:00.000Z');
    const weekTwoLast = backup('week-2-last', '2026-10-02T03:17:00.000Z');
    // Sunday 2026-09-27 belongs to the week of Monday 2026-09-21: the fourth.
    const beyondLimit = backup('beyond-limit', '2026-09-27T03:17:00.000Z');
    const all = [newest, weekOneEarly, weekOneLast, weekTwoLast, beyondLimit];

    it('keeps the last backup of each of the most recent weeks and expires the rest', () => {
      expect(
        service.selectExpired(
          all,
          policy({ retentionDays: 1, retentionWeeks: 3 }),
        ),
      ).toEqual([weekOneEarly, beyondLimit]);
    });

    it('keeps the only backup of the earliest week when it is stamped exactly at that week start', () => {
      const newest = backup('newest', '2026-10-13T01:00:00.000Z');
      const weekStart = backup('week-start', '2026-10-05T00:00:00.000Z');

      expect(
        service.selectExpired(
          [newest, weekStart],
          policy({ retentionDays: 1, retentionWeeks: 2 }),
        ),
      ).toEqual([]);
    });

    it('keeps only the daily window and the newest backup when both tiers are 0', () => {
      expect(service.selectExpired(all, policy({ retentionDays: 1 }))).toEqual([
        weekOneEarly,
        weekOneLast,
        weekTwoLast,
        beyondLimit,
      ]);
    });

    it('starts weeks on Monday 00:00 UTC', () => {
      const sunday = backup('sunday-night', '2026-10-11T23:59:00.000Z');
      const monday = backup('monday-midnight', '2026-10-12T00:00:00.000Z');

      expect(
        service.selectExpired(
          [newest, sunday, monday],
          policy({ retentionDays: 1, retentionWeeks: 2 }),
        ),
      ).toEqual([monday]);
    });

    it('counts weeks across a year boundary', () => {
      // A Tuesday: the current week starts Monday 2027-01-04.
      const now = new Date('2027-01-05T03:17:00.000Z');
      const januaryNewest = backup('newest', '2027-01-05T01:00:00.000Z');
      const newYearsEve = backup('new-years-eve', '2026-12-31T03:17:00.000Z');
      const beforeLimit = backup('before-limit', '2026-12-27T03:17:00.000Z');

      expect(
        service.selectExpired(
          [januaryNewest, newYearsEve, beforeLimit],
          policy({ now, retentionDays: 1, retentionWeeks: 2 }),
        ),
      ).toEqual([beforeLimit]);
    });
  });

  describe('monthly tier', () => {
    const newest = backup('newest', '2026-10-13T01:00:00.000Z');

    it('keeps the last backup of each of the most recent months and expires the rest', () => {
      const octoberEarly = backup('october-early', '2026-10-01T03:17:00.000Z');
      const septemberEarly = backup(
        'september-early',
        '2026-09-01T03:17:00.000Z',
      );
      const septemberLast = backup(
        'september-last',
        '2026-09-30T03:17:00.000Z',
      );
      const augustLast = backup('august-last', '2026-08-31T03:17:00.000Z');
      const julyLast = backup('july-last', '2026-07-31T03:17:00.000Z');

      expect(
        service.selectExpired(
          [
            newest,
            octoberEarly,
            septemberEarly,
            septemberLast,
            augustLast,
            julyLast,
          ],
          policy({ retentionDays: 1, retentionMonths: 3 }),
        ),
      ).toEqual([octoberEarly, septemberEarly, julyLast]);
    });

    it('starts months on the 1st at 00:00 UTC', () => {
      const septemberLastMinute = backup(
        'september-last-minute',
        '2026-09-30T23:59:00.000Z',
      );
      const octoberFirstMinute = backup(
        'october-first-minute',
        '2026-10-01T00:00:00.000Z',
      );

      expect(
        service.selectExpired(
          [newest, septemberLastMinute, octoberFirstMinute],
          policy({ retentionDays: 1, retentionMonths: 2 }),
        ),
      ).toEqual([octoberFirstMinute]);
    });

    it('counts months across a year boundary', () => {
      const now = new Date('2027-01-05T03:17:00.000Z');
      const januaryNewest = backup('newest', '2027-01-05T01:00:00.000Z');
      const decemberLast = backup('december-last', '2026-12-31T03:17:00.000Z');
      const novemberLast = backup('november-last', '2026-11-30T03:17:00.000Z');
      const octoberLast = backup('october-last', '2026-10-31T03:17:00.000Z');

      expect(
        service.selectExpired(
          [januaryNewest, decemberLast, novemberLast, octoberLast],
          policy({ now, retentionDays: 1, retentionMonths: 3 }),
        ),
      ).toEqual([octoberLast]);
    });

    it('skips an empty month instead of reaching further back', () => {
      const augustLast = backup('august-last', '2026-08-15T03:17:00.000Z');
      const juneLast = backup('june-last', '2026-06-15T03:17:00.000Z');

      expect(
        service.selectExpired(
          [newest, augustLast, juneLast],
          policy({ retentionDays: 1, retentionMonths: 3 }),
        ),
      ).toEqual([juneLast]);
    });

    it('picks the representative among backups inside the daily window', () => {
      // The 30-day window reaches back to 2026-09-13T03:17Z.
      const septemberInWindow = backup(
        'september-in-window',
        '2026-09-20T03:17:00.000Z',
      );
      const septemberOutOfWindow = backup(
        'september-out-of-window',
        '2026-09-05T03:17:00.000Z',
      );

      expect(
        service.selectExpired(
          [newest, septemberInWindow, septemberOutOfWindow],
          policy({ retentionDays: 30, retentionMonths: 2 }),
        ),
      ).toEqual([septemberOutOfWindow]);
    });

    // Both input orders, so neither "first seen wins" nor "last seen wins"
    // can pass by accident.
    it.each([
      ['a before b', ['september-a', 'september-b']],
      ['b before a', ['september-b', 'september-a']],
    ])(
      'breaks an upload-time tie by the lexically later key (%s)',
      (_order, keys) => {
        const tied = keys.map((key) => backup(key, '2026-09-15T00:00:00.000Z'));

        expect(
          service
            .selectExpired(
              [newest, ...tied],
              policy({ retentionDays: 1, retentionMonths: 2 }),
            )
            .map((expired) => expired.key),
        ).toEqual(['september-a']);
      },
    );
  });

  describe('combined tiers', () => {
    it('keeps a backup that either tier selects', () => {
      const newest = backup('newest', '2026-10-13T01:00:00.000Z');
      const weekOneLast = backup('week-1-last', '2026-10-11T03:17:00.000Z');
      // Week of 2026-09-28 is outside two weeks, but it is September's last.
      const septemberLast = backup(
        'september-last',
        '2026-09-30T03:17:00.000Z',
      );
      const septemberEarly = backup(
        'september-early',
        '2026-09-10T03:17:00.000Z',
      );

      expect(
        service.selectExpired(
          [newest, weekOneLast, septemberLast, septemberEarly],
          policy({ retentionDays: 1, retentionWeeks: 2, retentionMonths: 2 }),
        ),
      ).toEqual([septemberEarly]);
    });

    it('still throws on an unparseable timestamp with the tiers on', () => {
      const a = backup('a', '2025-01-01T00:00:00.000Z');
      const bad = backup('bad-key', 'not a date');

      expect(() =>
        service.selectExpired(
          [a, bad],
          policy({ retentionWeeks: 8, retentionMonths: 12 }),
        ),
      ).toThrow(/bad-key.*unparseable/v);
    });

    it.each([
      ['retentionWeeks', -1],
      ['retentionWeeks', 1.5],
      ['retentionWeeks', Number.NaN],
      ['retentionMonths', -1],
      ['retentionMonths', 1.5],
      ['retentionMonths', Number.POSITIVE_INFINITY],
    ] as const)('throws when %s is %s', (name, value) => {
      const a = backup('a', '2025-01-01T00:00:00.000Z');

      expect(() =>
        service.selectExpired([a], policy({ [name]: value })),
      ).toThrow(`${name} must be a non-negative integer`);
    });
  });
});
