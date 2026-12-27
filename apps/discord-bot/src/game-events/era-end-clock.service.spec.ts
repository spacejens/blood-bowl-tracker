import { EraEndEventsService } from '@blood-bowl-tracker/game-data';
import { GameEventOriginContextService } from '@blood-bowl-tracker/game-events';
import { EraEndDateService } from '@blood-bowl-tracker/game-rules';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { defined } from '@blood-bowl-tracker/test-support';
import { Logger } from '@nestjs/common';
import { SchedulerRegistry } from '@nestjs/schedule';
import { Test } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { ClockService } from '../shared/clock.service';
import {
  ERA_END_CLOCK_CRON,
  ERA_END_CLOCK_JOB_NAME,
  EraEndClockService,
} from './era-end-clock.service';

describe('EraEndClockService', () => {
  let service: EraEndClockService;
  let eraEndEvents: MockProxy<EraEndEventsService>;
  let originContext: MockProxy<GameEventOriginContextService>;
  let clock: MockProxy<ClockService>;
  let registry: MockProxy<SchedulerRegistry>;
  let errorLog: MockProxy<ErrorLogService>;

  beforeEach(async () => {
    eraEndEvents = mock<EraEndEventsService>();
    eraEndEvents.publishEndedEras.mockResolvedValue(0);
    originContext = mock<GameEventOriginContextService>();
    originContext.run.mockImplementation((_origin, work) => work());
    clock = mock<ClockService>();
    clock.now.mockReturnValue(new Date('2026-12-11T05:00:00Z'));
    registry = mock<SchedulerRegistry>();
    errorLog = mock<ErrorLogService>();
    const moduleRef = await Test.createTestingModule({
      providers: [
        EraEndClockService,
        EraEndDateService,
        { provide: EraEndEventsService, useValue: eraEndEvents },
        { provide: GameEventOriginContextService, useValue: originContext },
        { provide: ClockService, useValue: clock },
        { provide: SchedulerRegistry, useValue: registry },
        { provide: ErrorLogService, useValue: errorLog },
      ],
    }).compile();
    service = moduleRef.get(EraEndClockService);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('registers a daily cron job and runs one tick immediately', async () => {
    service.start();

    expect(registry.addCronJob).toHaveBeenCalledTimes(1);
    expect(registry.addCronJob.mock.calls[0]?.[0]).toBe(ERA_END_CLOCK_JOB_NAME);
    const job = defined(registry.addCronJob.mock.calls[0]?.[1]);
    expect(job.isActive).toBe(true);
    expect(job.cronTime.source).toBe(ERA_END_CLOCK_CRON);
    expect(job.cronTime.timeZone).toBe('UTC');
    void job.stop();
    await new Promise((resolve) => setImmediate(resolve));
    expect(eraEndEvents.publishEndedEras).toHaveBeenCalledTimes(1);
  });

  it('publishes ended eras for the UTC date under the clock origin', async () => {
    clock.now.mockReturnValue(new Date('2026-12-11T23:30:00-05:00'));
    let captured: (() => Promise<unknown>) | undefined;
    originContext.run.mockImplementation((_origin, work) => {
      captured = work;
      return Promise.resolve(undefined);
    });

    await service.tick();

    expect(originContext.run).toHaveBeenCalledWith(
      'clock',
      expect.any(Function),
    );
    expect(eraEndEvents.publishEndedEras).not.toHaveBeenCalled();
    await captured?.();
    expect(eraEndEvents.publishEndedEras).toHaveBeenCalledWith('2026-12-12');
  });

  it('uses the date of the clock for the UTC day', async () => {
    await service.tick();

    expect(eraEndEvents.publishEndedEras).toHaveBeenCalledWith('2026-12-11');
  });

  it('logs a failure instead of throwing', async () => {
    const error = new Error('db down');
    eraEndEvents.publishEndedEras.mockRejectedValue(error);

    await expect(service.tick()).resolves.toBeUndefined();

    expect(errorLog.logError).toHaveBeenCalledWith(
      expect.anything(),
      'Failed to publish ended eras',
      error,
    );
  });

  it('logs how many eras were published, without an error', async () => {
    const log = vi
      .spyOn(Logger.prototype, 'log')
      .mockImplementation(() => undefined);
    eraEndEvents.publishEndedEras.mockResolvedValue(2);

    await service.tick();

    expect(log).toHaveBeenCalledWith('Published era_ended for 2 era(s)');
    expect(errorLog.logError).not.toHaveBeenCalled();
  });

  it('logs nothing when no era was published', async () => {
    const log = vi
      .spyOn(Logger.prototype, 'log')
      .mockImplementation(() => undefined);

    await service.tick();

    expect(log).not.toHaveBeenCalled();
  });
});
