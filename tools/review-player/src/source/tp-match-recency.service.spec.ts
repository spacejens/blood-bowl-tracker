import { TpIdOrderService } from '@blood-bowl-tracker/read-tp-files';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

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
      ).toBe(Date.parse(START));
    });

    it('falls back to the scheduled date, then the creation instant', () => {
      expect(
        service.playedAt({
          scoreResume: { startInstant: null },
          scheduledDate: SCHEDULED,
          createdInstant: CREATED,
        }),
      ).toBe(Date.parse(SCHEDULED));
      expect(
        service.playedAt({ scheduledDate: null, createdInstant: CREATED }),
      ).toBe(Date.parse(CREATED));
    });

    it('skips a value that is no date', () => {
      expect(
        service.playedAt({ scheduledDate: 'soon', createdInstant: CREATED }),
      ).toBe(Date.parse(CREATED));
    });

    it('is null when the match names no time at all', () => {
      expect(service.playedAt({})).toBeNull();
      expect(service.playedAt(null)).toBeNull();
      expect(service.playedAt({ createdInstant: 5 })).toBeNull();
    });
  });

  describe('isAtLeast', () => {
    it('takes any match before any other', () => {
      expect(service.isAtLeast({ matchId: '1', playedAt: null }, null)).toBe(
        true,
      );
    });

    it('orders UUID matches by when they were played', () => {
      const earlier = { matchId: UUID_B, playedAt: Date.parse(CREATED) };
      const later = { matchId: UUID_A, playedAt: Date.parse(START) };

      expect(service.isAtLeast(later, earlier)).toBe(true);
      expect(service.isAtLeast(earlier, later)).toBe(false);
    });

    it('orders by play time over id order, numeric ids included', () => {
      expect(
        service.isAtLeast(
          { matchId: '100', playedAt: Date.parse(START) },
          { matchId: UUID_A, playedAt: Date.parse(CREATED) },
        ),
      ).toBe(true);
    });

    it('falls back to id order when either time is missing', () => {
      expect(
        service.isAtLeast(
          { matchId: '2', playedAt: null },
          { matchId: '1', playedAt: Date.parse(START) },
        ),
      ).toBe(true);
      expect(
        service.isAtLeast(
          { matchId: '1', playedAt: Date.parse(START) },
          { matchId: '2', playedAt: null },
        ),
      ).toBe(false);
    });

    it('falls back to id order on equal times, a tie counting as at least', () => {
      const at = Date.parse(START);

      expect(
        service.isAtLeast(
          { matchId: '1', playedAt: at },
          { matchId: '2', playedAt: at },
        ),
      ).toBe(false);
      expect(
        service.isAtLeast(
          { matchId: '2', playedAt: at },
          { matchId: '2', playedAt: at },
        ),
      ).toBe(true);
    });
  });
});
