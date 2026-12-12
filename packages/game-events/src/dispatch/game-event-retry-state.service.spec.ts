import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import {
  GameEventRetryStateService,
  MAX_HANDLER_ATTEMPTS,
  RETRY_BACKOFF_POLLS,
} from './game-event-retry-state.service.js';

describe('GameEventRetryStateService', () => {
  let service: GameEventRetryStateService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [GameEventRetryStateService],
    }).compile();
    service = moduleRef.get(GameEventRetryStateService);
  });

  const waitsOf = (subscriber: string, eventId: number): number => {
    let waits = 0;
    while (service.shouldWait(subscriber, eventId)) {
      waits += 1;
      if (waits > 100) {
        throw new Error('never stops waiting');
      }
    }
    return waits;
  };

  it('exposes the backoff schedule and attempt limit', () => {
    expect(RETRY_BACKOFF_POLLS).toEqual([1, 4, 16]);
    expect(MAX_HANDLER_ATTEMPTS).toBe(4);
  });

  it('does not wait when there is no failure', () => {
    expect(service.shouldWait('a', 1)).toBe(false);
  });

  it('waits exactly the scheduled polls after each failure and gives up on the last', () => {
    expect(service.recordFailure('a', 1)).toBe('retry');
    expect(waitsOf('a', 1)).toBe(1);
    expect(service.recordFailure('a', 1)).toBe('retry');
    expect(waitsOf('a', 1)).toBe(4);
    expect(service.recordFailure('a', 1)).toBe('retry');
    expect(waitsOf('a', 1)).toBe(16);
    expect(service.recordFailure('a', 1)).toBe('give-up');
    expect(service.shouldWait('a', 1)).toBe(false);
  });

  it('starts over after giving up', () => {
    for (let i = 0; i < MAX_HANDLER_ATTEMPTS; i += 1) {
      service.recordFailure('a', 1);
    }
    expect(service.recordFailure('a', 1)).toBe('retry');
    expect(waitsOf('a', 1)).toBe(1);
  });

  it('resets the count when a different event fails', () => {
    service.recordFailure('a', 1);
    service.recordFailure('a', 1);
    expect(service.recordFailure('a', 2)).toBe('retry');
    expect(waitsOf('a', 2)).toBe(1);
  });

  it('does not make a different event wait', () => {
    service.recordFailure('a', 1);
    expect(service.shouldWait('a', 2)).toBe(false);
  });

  it('keeps subscribers independent', () => {
    service.recordFailure('a', 1);
    expect(service.shouldWait('b', 1)).toBe(false);
    expect(service.shouldWait('a', 1)).toBe(true);
  });

  it('forgets a subscriber on clear', () => {
    service.recordFailure('a', 1);
    service.clear('a');
    expect(service.shouldWait('a', 1)).toBe(false);
    service.recordFailure('a', 1);
    service.recordFailure('a', 1);
    service.clear('a');
    expect(service.recordFailure('a', 1)).toBe('retry');
    expect(waitsOf('a', 1)).toBe(1);
  });
});
