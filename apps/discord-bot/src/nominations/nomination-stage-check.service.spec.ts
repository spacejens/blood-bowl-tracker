import { NominationStagesService } from '@blood-bowl-tracker/game-data';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { DiscordBotConfigService } from '../discord-bot-config.service';
import { ClockService } from '../shared/clock.service';
import { NominationStageCheckService } from './nomination-stage-check.service';

describe('NominationStageCheckService', () => {
  const now = new Date('2026-12-28T12:00:00Z');
  let service: NominationStageCheckService;
  let stages: MockProxy<NominationStagesService>;
  let config: MockProxy<DiscordBotConfigService>;
  let errorLog: MockProxy<ErrorLogService>;

  beforeEach(async () => {
    stages = mock<NominationStagesService>();
    stages.advance.mockResolvedValue({ graceStarted: [], votingStarted: [] });
    config = mock<DiscordBotConfigService>();
    config.getNominationGracePeriodHours.mockReturnValue(6);
    const clock = mock<ClockService>();
    clock.now.mockReturnValue(now);
    errorLog = mock<ErrorLogService>();
    const moduleRef = await Test.createTestingModule({
      providers: [
        NominationStageCheckService,
        { provide: NominationStagesService, useValue: stages },
        { provide: DiscordBotConfigService, useValue: config },
        { provide: ClockService, useValue: clock },
        { provide: ErrorLogService, useValue: errorLog },
      ],
    }).compile();
    service = moduleRef.get(NominationStageCheckService);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('reads the grace period setting when the module starts', () => {
    service.onModuleInit();

    expect(config.getNominationGracePeriodHours).toHaveBeenCalledTimes(1);
  });

  it('fails startup on an invalid grace period setting', () => {
    const error = new Error('invalid setting');
    config.getNominationGracePeriodHours.mockImplementation(() => {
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
});
