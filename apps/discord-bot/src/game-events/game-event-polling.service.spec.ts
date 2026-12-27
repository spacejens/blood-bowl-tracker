import { GameEventDispatcherService } from '@blood-bowl-tracker/game-events';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { defined } from '@blood-bowl-tracker/test-support';
import { SchedulerRegistry } from '@nestjs/schedule';
import { Test } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import {
  GAME_EVENT_POLL_INTERVAL_MS,
  GAME_EVENT_POLLING_INTERVAL_NAME,
  GameEventPollingService,
} from './game-event-polling.service';

describe('GameEventPollingService', () => {
  let service: GameEventPollingService;
  let dispatcher: MockProxy<GameEventDispatcherService>;
  let registry: MockProxy<SchedulerRegistry>;
  let errorLog: MockProxy<ErrorLogService>;

  beforeEach(async () => {
    dispatcher = mock<GameEventDispatcherService>();
    dispatcher.pollAll.mockResolvedValue(undefined);
    registry = mock<SchedulerRegistry>();
    errorLog = mock<ErrorLogService>();
    const moduleRef = await Test.createTestingModule({
      providers: [
        GameEventPollingService,
        { provide: GameEventDispatcherService, useValue: dispatcher },
        { provide: SchedulerRegistry, useValue: registry },
        { provide: ErrorLogService, useValue: errorLog },
      ],
    }).compile();
    service = moduleRef.get(GameEventPollingService);
  });

  afterEach(() => {
    service.onModuleDestroy();
    vi.restoreAllMocks();
  });

  it('registers a polling interval', () => {
    const setIntervalSpy = vi.spyOn(globalThis, 'setInterval');

    service.start();

    expect(setIntervalSpy).toHaveBeenCalledWith(
      expect.any(Function),
      GAME_EVENT_POLL_INTERVAL_MS,
    );
    expect(registry.addInterval).toHaveBeenCalledWith(
      GAME_EVENT_POLLING_INTERVAL_NAME,
      expect.anything(),
    );
  });

  it('polls the dispatcher on every tick, even while a poll is still running', async () => {
    const setIntervalSpy = vi.spyOn(globalThis, 'setInterval');
    dispatcher.pollAll.mockReturnValue(new Promise<void>(() => undefined));
    service.start();
    const tick = defined(setIntervalSpy.mock.calls[0]?.[0]) as () => void;

    tick();
    tick();

    await Promise.resolve();
    expect(dispatcher.pollAll).toHaveBeenCalledTimes(2);
  });

  it('logs a failed poll instead of throwing', async () => {
    const error = new Error('db down');
    dispatcher.pollAll.mockRejectedValue(error);

    await expect(service.tick()).resolves.toBeUndefined();

    expect(errorLog.logError).toHaveBeenCalledWith(
      expect.anything(),
      'Game event poll failed',
      error,
    );
  });

  it('stops polling on shutdown', () => {
    const handle = setInterval(() => undefined, 1_000_000);
    registry.addInterval.mockImplementation(() => undefined);
    vi.spyOn(globalThis, 'setInterval').mockReturnValue(handle);
    const clearSpy = vi.spyOn(globalThis, 'clearInterval');
    service.start();

    service.onModuleDestroy();

    expect(clearSpy).toHaveBeenCalledWith(handle);
    clearInterval(handle);
  });

  it('does nothing on shutdown when never started', () => {
    expect(() => {
      service.onModuleDestroy();
    }).not.toThrow();
  });
});
