import { GameEventPrunerService } from '@blood-bowl-tracker/game-events';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { defined } from '@blood-bowl-tracker/test-support';
import { Logger } from '@nestjs/common';
import { SchedulerRegistry } from '@nestjs/schedule';
import { Test } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import {
  GAME_EVENT_PRUNING_CRON,
  GAME_EVENT_PRUNING_JOB_NAME,
  GameEventPruningClockService,
} from './game-event-pruning-clock.service';

describe('GameEventPruningClockService', () => {
  let service: GameEventPruningClockService;
  let pruner: MockProxy<GameEventPrunerService>;
  let registry: MockProxy<SchedulerRegistry>;
  let errorLog: MockProxy<ErrorLogService>;

  beforeEach(async () => {
    pruner = mock<GameEventPrunerService>();
    pruner.prune.mockResolvedValue(0);
    registry = mock<SchedulerRegistry>();
    errorLog = mock<ErrorLogService>();
    const moduleRef = await Test.createTestingModule({
      providers: [
        GameEventPruningClockService,
        { provide: GameEventPrunerService, useValue: pruner },
        { provide: SchedulerRegistry, useValue: registry },
        { provide: ErrorLogService, useValue: errorLog },
      ],
    }).compile();
    service = moduleRef.get(GameEventPruningClockService);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('registers a daily cron job and runs one tick immediately', async () => {
    service.start();

    expect(registry.addCronJob).toHaveBeenCalledTimes(1);
    expect(registry.addCronJob.mock.calls[0]?.[0]).toBe(
      GAME_EVENT_PRUNING_JOB_NAME,
    );
    const job = defined(registry.addCronJob.mock.calls[0]?.[1]);
    expect(job.isActive).toBe(true);
    expect(job.cronTime.source).toBe(GAME_EVENT_PRUNING_CRON);
    expect(job.cronTime.timeZone).toBe('UTC');
    void job.stop();
    await new Promise((resolve) => setImmediate(resolve));
    expect(pruner.prune).toHaveBeenCalledTimes(1);
  });

  it('runs at 07:00 UTC under the game-event-pruning name', () => {
    expect(GAME_EVENT_PRUNING_CRON).toBe('0 7 * * *');
    expect(GAME_EVENT_PRUNING_JOB_NAME).toBe('game-event-pruning');
  });

  it('logs how many events were pruned, without an error', async () => {
    const log = vi
      .spyOn(Logger.prototype, 'log')
      .mockImplementation(() => undefined);
    pruner.prune.mockResolvedValue(1200);

    await service.tick();

    expect(log).toHaveBeenCalledWith('Pruned 1200 game event(s)');
    expect(errorLog.logError).not.toHaveBeenCalled();
  });

  it('logs nothing when no event was pruned', async () => {
    const log = vi
      .spyOn(Logger.prototype, 'log')
      .mockImplementation(() => undefined);

    await service.tick();

    expect(pruner.prune).toHaveBeenCalledTimes(1);
    expect(log).not.toHaveBeenCalled();
  });

  it('logs a failure instead of throwing', async () => {
    const error = new Error('restrict violation');
    pruner.prune.mockRejectedValue(error);

    await expect(service.tick()).resolves.toBeUndefined();

    expect(errorLog.logError).toHaveBeenCalledWith(
      expect.anything(),
      'Failed to prune game events',
      error,
    );
  });
});
