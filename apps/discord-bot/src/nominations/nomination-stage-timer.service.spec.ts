import { Test } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { NominationStageTimerService } from './nomination-stage-timer.service';

describe('NominationStageTimerService', () => {
  let service: NominationStageTimerService;

  beforeEach(async () => {
    vi.useFakeTimers();
    const moduleRef = await Test.createTestingModule({
      providers: [NominationStageTimerService],
    }).compile();
    service = moduleRef.get(NominationStageTimerService);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('calls back once, after the delay', async () => {
    const onElapsed = vi.fn();

    service.arm(5000, onElapsed);
    await vi.advanceTimersByTimeAsync(4999);
    expect(onElapsed).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(onElapsed).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(onElapsed).toHaveBeenCalledTimes(1);
  });

  it('replaces an earlier timer', async () => {
    const first = vi.fn();
    const second = vi.fn();

    service.arm(2000, first);
    service.arm(5000, second);
    await vi.advanceTimersByTimeAsync(5000);

    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });

  it('keeps an armed timer that elapses sooner', async () => {
    const deadline = vi.fn();
    const retry = vi.fn();

    service.arm(2000, deadline);
    service.armIfSooner(5000, retry);
    await vi.advanceTimersByTimeAsync(5000);

    expect(deadline).toHaveBeenCalledTimes(1);
    expect(retry).not.toHaveBeenCalled();
  });

  it('replaces an armed timer that elapses later', async () => {
    const deadline = vi.fn();
    const retry = vi.fn();

    service.arm(8000, deadline);
    service.armIfSooner(5000, retry);
    await vi.advanceTimersByTimeAsync(8000);

    expect(deadline).not.toHaveBeenCalled();
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it.each(['elapsed', 'cleared'] as const)(
    'arms the later timer once the earlier one has %s',
    async (ending) => {
      const retry = vi.fn();
      service.arm(2000, vi.fn());
      if (ending === 'elapsed') {
        await vi.advanceTimersByTimeAsync(2000);
      } else {
        service.clear();
      }

      service.armIfSooner(5000, retry);
      await vi.advanceTimersByTimeAsync(5000);

      expect(retry).toHaveBeenCalledTimes(1);
    },
  );

  it.each([-5000, 0, 999])('waits at least a second for %i ms', async (ms) => {
    const onElapsed = vi.fn();

    service.arm(ms, onElapsed);
    await vi.advanceTimersByTimeAsync(999);
    expect(onElapsed).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(onElapsed).toHaveBeenCalledTimes(1);
  });

  it('caps the delay at the longest a timer can wait', () => {
    const setTimer = vi.spyOn(globalThis, 'setTimeout');

    service.arm(2 ** 40, vi.fn());

    expect(setTimer).toHaveBeenCalledWith(expect.any(Function), 2 ** 31 - 1);
  });

  it('cancels the timer when cleared', () => {
    service.arm(5000, vi.fn());

    service.clear();

    expect(vi.getTimerCount()).toBe(0);
  });

  it('cancels the timer on module destroy and arms no more', () => {
    service.arm(5000, vi.fn());

    service.onModuleDestroy();
    service.arm(5000, vi.fn());

    expect(vi.getTimerCount()).toBe(0);
  });

  it('does not keep the process alive', () => {
    vi.useRealTimers();
    const setTimer = vi.spyOn(globalThis, 'setTimeout');

    service.arm(60_000, vi.fn());

    const timer: unknown = setTimer.mock.results[0]?.value;
    expect(timer).toSatisfy((armed: NodeJS.Timeout) => !armed.hasRef());
    service.clear();
  });
});
