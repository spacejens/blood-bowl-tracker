import { NominationStagesService } from '@blood-bowl-tracker/game-data';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { defined } from '@blood-bowl-tracker/test-support';
import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { DatabaseTimeoutService } from '../database-timeout.service';
import {
  mockDatabaseTimeout,
  stubDatabaseTimeoutOnce,
} from '../database-timeout-mock.test-helpers';
import { DiscordBotConfigService } from '../discord-bot-config.service';
import { ClockService } from '../shared/clock.service';
import { NominationAnnouncementsService } from './nomination-announcements.service';
import { NominationStageCheckService } from './nomination-stage-check.service';
import { NominationStageTimerService } from './nomination-stage-timer.service';

describe('NominationStageCheckService', () => {
  const now = new Date('2026-12-28T12:00:00Z');
  let service: NominationStageCheckService;
  let stages: MockProxy<NominationStagesService>;
  let config: MockProxy<DiscordBotConfigService>;
  let errorLog: MockProxy<ErrorLogService>;
  let timer: MockProxy<NominationStageTimerService>;
  let databaseTimeout: MockProxy<DatabaseTimeoutService>;
  let announcements: MockProxy<NominationAnnouncementsService>;

  beforeEach(async () => {
    stages = mock<NominationStagesService>();
    stages.advance.mockResolvedValue({ graceStarted: [], votingStarted: [] });
    config = mock<DiscordBotConfigService>();
    config.getNominationGracePeriodHours.mockReturnValue(6);
    const clock = mock<ClockService>();
    clock.now.mockReturnValue(now);
    errorLog = mock<ErrorLogService>();
    timer = mock<NominationStageTimerService>();
    databaseTimeout = mockDatabaseTimeout();
    announcements = mock<NominationAnnouncementsService>();
    announcements.announceDue.mockResolvedValue('done');
    const moduleRef = await Test.createTestingModule({
      providers: [
        NominationStageCheckService,
        { provide: NominationStagesService, useValue: stages },
        { provide: DiscordBotConfigService, useValue: config },
        { provide: ClockService, useValue: clock },
        { provide: ErrorLogService, useValue: errorLog },
        { provide: NominationStageTimerService, useValue: timer },
        { provide: DatabaseTimeoutService, useValue: databaseTimeout },
        { provide: NominationAnnouncementsService, useValue: announcements },
      ],
    }).compile();
    service = moduleRef.get(NominationStageCheckService);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const periods = [
    'getNominationGracePeriodHours',
    'getNominationVotingPeriodHours',
    'getNominationRevotePeriodHours',
  ] as const;

  it.each(periods)('reads %s when the module starts', (getter) => {
    service.onModuleInit();

    expect(config[getter]).toHaveBeenCalledTimes(1);
  });

  it.each(periods)('fails startup when %s is invalid', (getter) => {
    const error = new Error('invalid setting');
    config[getter].mockImplementation(() => {
      throw error;
    });

    expect(() => {
      service.onModuleInit();
    }).toThrow(error);
  });

  it('advances stages at the current time with the configured hours', async () => {
    await service.check();

    expect(stages.advance).toHaveBeenCalledWith({
      now,
      gracePeriodHours: 6,
    });
  });

  it('logs the competitions whose grace period started', async () => {
    const log = vi
      .spyOn(Logger.prototype, 'log')
      .mockImplementation(() => undefined);
    stages.advance.mockResolvedValue({
      graceStarted: [3, 4],
      votingStarted: [],
    });

    await service.check();

    expect(log.mock.calls).toEqual([
      ['Nomination grace period started for competition(s) 3, 4'],
    ]);
  });

  it('logs the competitions whose nominations closed', async () => {
    const log = vi
      .spyOn(Logger.prototype, 'log')
      .mockImplementation(() => undefined);
    stages.advance.mockResolvedValue({
      graceStarted: [],
      votingStarted: [5],
    });

    await service.check();

    expect(log.mock.calls).toEqual([
      ['Nominations closed for competition(s) 5'],
    ]);
  });

  it('logs nothing when no competition moved on', async () => {
    const log = vi
      .spyOn(Logger.prototype, 'log')
      .mockImplementation(() => undefined);

    await service.check();

    expect(log).not.toHaveBeenCalled();
    expect(errorLog.logError).not.toHaveBeenCalled();
  });

  it('logs a failure instead of throwing', async () => {
    const error = new Error('db down');
    stages.advance.mockRejectedValue(error);

    await expect(service.check()).resolves.toBeUndefined();

    expect(errorLog.logError).toHaveBeenCalledWith(
      expect.anything(),
      'Failed to check nomination stages',
      error,
    );
  });

  it('arms the timer for the next grace period end', async () => {
    stages.nextGraceEnd.mockResolvedValue(new Date('2026-12-28T14:00:00Z'));

    await service.check();

    expect(timer.arm).toHaveBeenCalledWith(7_200_000, expect.any(Function));
    expect(timer.clear).not.toHaveBeenCalled();
  });

  it('clears the timer with no grace period running', async () => {
    stages.nextGraceEnd.mockResolvedValue(undefined);

    await service.check();

    expect(timer.clear).toHaveBeenCalledTimes(1);
    expect(timer.arm).not.toHaveBeenCalled();
  });

  it('checks again when the timer elapses', async () => {
    stages.nextGraceEnd.mockResolvedValueOnce(now);
    await service.check();

    defined(timer.arm.mock.calls[0])[1]();
    await vi.waitFor(() => {
      expect(timer.clear).toHaveBeenCalledTimes(1);
    });

    expect(stages.advance).toHaveBeenCalledTimes(2);
  });

  it.each(['advance', 'nextGraceEnd'] as const)(
    'arms a retry in five minutes when %s fails',
    async (method) => {
      stages[method].mockRejectedValue(new Error('db down'));

      await expect(service.check()).resolves.toBeUndefined();

      expect(errorLog.logError).toHaveBeenCalledTimes(1);
      expect(timer.armIfSooner).toHaveBeenCalledWith(
        300_000,
        expect.any(Function),
      );
      expect(timer.arm).not.toHaveBeenCalled();
    },
  );

  it('limits how long a check may take', async () => {
    await service.check();

    expect(databaseTimeout.run).toHaveBeenCalledWith(
      expect.any(Promise),
      'timed_out',
      30_000,
    );
  });

  it('logs a stalled check as failed and arms a retry', async () => {
    stages.advance.mockReturnValueOnce(Promise.withResolvers<never>().promise);
    stubDatabaseTimeoutOnce(databaseTimeout);

    await service.check();

    expect(errorLog.logError).toHaveBeenCalledWith(
      expect.anything(),
      'Failed to check nomination stages',
      new Error('Nomination stage check did not finish within 30000 ms'),
    );
    expect(timer.armIfSooner).toHaveBeenCalledWith(
      300_000,
      expect.any(Function),
    );
  });

  it('checks again when the retry timer elapses', async () => {
    stages.advance.mockRejectedValueOnce(new Error('db down'));
    await service.check();

    defined(timer.armIfSooner.mock.calls[0])[1]();

    await vi.waitFor(() => {
      expect(stages.advance).toHaveBeenCalledTimes(2);
    });
  });

  it.each([new Date('2026-12-28T13:00:00Z'), undefined])(
    'leaves the timer alone when a stalled check completes late with %s',
    async (graceEndsAt) => {
      const stale = Promise.withResolvers<Date | undefined>();
      stages.nextGraceEnd.mockReturnValueOnce(stale.promise);
      stubDatabaseTimeoutOnce(databaseTimeout);
      await service.check();
      stages.nextGraceEnd.mockResolvedValue(new Date('2026-12-28T14:00:00Z'));
      await service.check();

      stale.resolve(graceEndsAt);
      await new Promise((resolve) => setImmediate(resolve));

      expect(timer.arm.mock.calls).toEqual([[7_200_000, expect.any(Function)]]);
      expect(timer.clear).not.toHaveBeenCalled();
    },
  );

  it('still runs later checks when reporting a failure throws', async () => {
    stages.advance.mockRejectedValueOnce(new Error('db down'));
    errorLog.logError.mockImplementationOnce(() => {
      throw new Error('log down');
    });

    await expect(service.check()).resolves.toBeUndefined();
    await service.check();

    expect(stages.advance).toHaveBeenCalledTimes(2);
    expect(timer.armIfSooner).toHaveBeenCalledTimes(1);
  });

  it('runs concurrent checks one after the other', async () => {
    const first = Promise.withResolvers<Date | undefined>();
    stages.nextGraceEnd
      .mockReturnValueOnce(first.promise)
      .mockResolvedValueOnce(new Date('2026-12-28T13:00:00Z'));

    const checks = [service.check(), service.check()];
    await vi.waitFor(() => {
      expect(stages.nextGraceEnd).toHaveBeenCalledTimes(1);
    });
    await new Promise((resolve) => setImmediate(resolve));
    expect(stages.advance).toHaveBeenCalledTimes(1);
    first.resolve(undefined);
    await Promise.all(checks);

    // The newer reading is applied last, so the stale one cannot undo it.
    expect(timer.clear).toHaveBeenCalledBefore(timer.arm);
    expect(timer.arm).toHaveBeenCalledWith(3_600_000, expect.any(Function));
  });

  describe('announcements', () => {
    it('announces once the timer is set for the next grace period end', async () => {
      stages.nextGraceEnd.mockResolvedValue(new Date('2026-12-28T14:00:00Z'));

      await service.check();

      expect(announcements.announceDue).toHaveBeenCalledTimes(1);
      expect(timer.arm).toHaveBeenCalledBefore(announcements.announceDue);
      expect(databaseTimeout.run).toHaveBeenLastCalledWith(
        expect.any(Promise),
        'timed_out',
        60_000,
      );
      expect(timer.armIfSooner).not.toHaveBeenCalled();
    });

    it('announces nothing after a failed check', async () => {
      stages.advance.mockRejectedValue(new Error('db down'));

      await service.check();

      expect(announcements.announceDue).not.toHaveBeenCalled();
    });

    it('checks again in five minutes when an announcement failed', async () => {
      announcements.announceDue.mockResolvedValueOnce('failed');

      await service.check();

      expect(timer.armIfSooner).toHaveBeenCalledWith(
        300_000,
        expect.any(Function),
      );
      // The announcements service has logged the failure itself.
      expect(errorLog.logError).not.toHaveBeenCalled();

      defined(timer.armIfSooner.mock.calls[0])[1]();
      await vi.waitFor(() => {
        expect(announcements.announceDue).toHaveBeenCalledTimes(2);
      });
    });

    it('stops waiting for stalled announcements and arms a retry', async () => {
      announcements.announceDue.mockReturnValueOnce(
        Promise.withResolvers<never>().promise,
      );
      databaseTimeout.run.mockImplementationOnce(async (work) => work);
      stubDatabaseTimeoutOnce(databaseTimeout);

      await service.check();

      expect(errorLog.logError).toHaveBeenCalledWith(
        expect.anything(),
        'Failed to announce nominations',
        new Error('Nomination announcements did not finish within 60000 ms'),
      );
      expect(timer.armIfSooner).toHaveBeenCalledWith(
        300_000,
        expect.any(Function),
      );
    });

    it('arms a retry when announcements fail after the time limit', async () => {
      const late = Promise.withResolvers<'failed'>();
      announcements.announceDue.mockReturnValueOnce(late.promise);
      databaseTimeout.run.mockImplementationOnce(async (work) => work);
      stubDatabaseTimeoutOnce(databaseTimeout);
      await service.check();
      // A later check replaces the retry armed at the time limit.
      await service.check();
      expect(timer.clear).toHaveBeenCalledTimes(2);
      timer.armIfSooner.mockClear();

      late.resolve('failed');

      await vi.waitFor(() => {
        expect(timer.armIfSooner).toHaveBeenCalledWith(
          300_000,
          expect.any(Function),
        );
      });
    });
  });
});
