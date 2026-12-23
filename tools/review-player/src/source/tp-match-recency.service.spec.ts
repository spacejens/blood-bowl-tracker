import { TpIdOrderService } from '@blood-bowl-tracker/read-tp-files';
import { LenientPropertyService } from '@blood-bowl-tracker/review-harness';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import type {
  TpLatestSnapshot,
  TpMatchStamp,
} from './tp-match-recency.service';
import { TpMatchRecencyService } from './tp-match-recency.service';

const UUID_A = '400a295c-6de6-4f14-bea8-422dfd85cf4e';
const UUID_B = 'f0000000-0000-4000-8000-000000000000';
const START = '2026-05-10T18:00:00Z';
const SCHEDULED = '2026-05-09T00:00:00Z';
const CREATED = '2026-04-01T12:00:00Z';

describe('TpMatchRecencyService', () => {
  let service: TpMatchRecencyService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [
        TpMatchRecencyService,
        // Pure and dependency-free, so passed real rather than mocked.
        TpIdOrderService,
        // Pure and dependency-free, so passed real rather than mocked.
        LenientPropertyService,
      ],
    }).compile();
    service = moduleRef.get(TpMatchRecencyService);
  });

  describe('playedAt', () => {
    it('prefers the score resume start', () => {
      expect(
        service.playedAt({
          scoreResume: { startInstant: START },
          scheduledDate: SCHEDULED,
          createdInstant: CREATED,
        }),
      ).toEqual(new Date(START));
    });

    it('falls back to the scheduled date, then the creation instant', () => {
      expect(
        service.playedAt({
          scoreResume: { startInstant: null },
          scheduledDate: SCHEDULED,
          createdInstant: CREATED,
        }),
      ).toEqual(new Date(SCHEDULED));
      expect(
        service.playedAt({ scheduledDate: null, createdInstant: CREATED }),
      ).toEqual(new Date(CREATED));
    });

    it('skips a value that is no date', () => {
      expect(
        service.playedAt({ scheduledDate: 'soon', createdInstant: CREATED }),
      ).toEqual(new Date(CREATED));
    });

    it('is undefined when the match names no time at all', () => {
      expect(service.playedAt({})).toBeUndefined();
      expect(service.playedAt(null)).toBeUndefined();
      expect(service.playedAt({ createdInstant: 5 })).toBeUndefined();
    });
  });

  describe('latest', () => {
    const NUMERIC_100_LATEST = { matchId: '100', playedAt: new Date(START) };
    const NUMERIC_200_EARLIEST = {
      matchId: '200',
      playedAt: new Date(CREATED),
    };
    const UUID_BETWEEN = { matchId: UUID_A, playedAt: new Date(SCHEDULED) };

    /** The value of the latest stamp, offering them in this order. */
    function latestOf(stamps: TpMatchStamp[]): string {
      let latest: TpLatestSnapshot<string> | undefined = undefined;
      for (const stamp of stamps) {
        latest = service.offer(latest, { stamp, value: stamp.matchId });
      }
      if (latest === undefined) {
        throw new Error('no stamps offered');
      }
      return service.latestValue(latest);
    }

    /** Every order of the stamps, so the result cannot depend on scan order. */
    function orders(stamps: TpMatchStamp[]): TpMatchStamp[][] {
      if (stamps.length <= 1) {
        return [stamps];
      }
      return stamps.flatMap((stamp, index) =>
        orders(stamps.filter((_, other) => other !== index)).map((rest) => [
          stamp,
          ...rest,
        ]),
      );
    }

    it('takes the one match offered', () => {
      expect(latestOf([{ matchId: '1', playedAt: undefined }])).toBe('1');
    });

    it('orders numeric matches by id alone, even when their times disagree', () => {
      for (const order of orders([NUMERIC_100_LATEST, NUMERIC_200_EARLIEST])) {
        expect(latestOf(order)).toBe('200');
      }
    });

    it('orders numeric matches by id alone when a time is missing', () => {
      const stamps = [
        { matchId: '1', playedAt: new Date(START) },
        { matchId: '2', playedAt: undefined },
      ];
      for (const order of orders(stamps)) {
        expect(latestOf(order)).toBe('2');
      }
    });

    it('orders UUID matches by when they were played, whichever id sorts first', () => {
      // UUID_B sorts after UUID_A in id order, so only the times decide here.
      const stamps = [
        { matchId: UUID_B, playedAt: new Date(CREATED) },
        { matchId: UUID_A, playedAt: new Date(START) },
      ];
      for (const order of orders(stamps)) {
        expect(latestOf(order)).toBe(UUID_A);
      }
    });

    it('breaks a tie in play time between UUID matches by id order, in either offer order', () => {
      // Equal but distinct instances, as two files give them.
      const a = { matchId: UUID_A, playedAt: new Date(START) };
      const b = { matchId: UUID_B, playedAt: new Date(START) };

      expect(latestOf([a, b])).toBe(UUID_B);
      expect(latestOf([b, a])).toBe(UUID_B);
    });

    it('orders a set with a UUID match wholly by play time, so two numeric and one UUID match cannot cycle', () => {
      // By pairs, 200 beats 100 by id, 100 beats the UUID by time and the
      // UUID beats 200 by time: a cycle. The whole set is ordered by time.
      for (const order of orders([
        NUMERIC_100_LATEST,
        NUMERIC_200_EARLIEST,
        UUID_BETWEEN,
      ])) {
        expect(latestOf(order)).toBe('100');
      }
    });

    it('counts an undated match as older than every dated one in a set with a UUID match', () => {
      const stamps = [
        { matchId: '100', playedAt: new Date(CREATED) },
        { matchId: '900', playedAt: undefined },
        { matchId: UUID_B, playedAt: undefined },
        { matchId: UUID_A, playedAt: new Date(START) },
      ];
      for (const order of orders(stamps)) {
        expect(latestOf(order)).toBe(UUID_A);
      }
    });

    it('orders undated matches among themselves by id order', () => {
      const stamps = [
        { matchId: UUID_A, playedAt: undefined },
        { matchId: '900', playedAt: undefined },
        { matchId: UUID_B, playedAt: undefined },
      ];
      for (const order of orders(stamps)) {
        expect(latestOf(order)).toBe(UUID_B);
      }
    });

    it('lets the copy offered later win between two copies of one match', () => {
      let latest = service.offer(undefined, {
        stamp: { matchId: UUID_A, playedAt: new Date(START) },
        value: 'first copy',
      });
      latest = service.offer(latest, {
        stamp: { matchId: UUID_A, playedAt: new Date(START) },
        value: 'second copy',
      });

      expect(service.latestValue(latest)).toBe('second copy');
    });
  });
});
