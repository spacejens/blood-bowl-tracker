import { TP_EXTERNAL_SYSTEM } from '@blood-bowl-tracker/domain-enums';
import {
  CompetitionsService,
  ExternalSystemsService,
  NominationStagesService,
} from '@blood-bowl-tracker/game-data';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DeepMockProxy, MockProxy } from 'vitest-mock-extended';
import { mock, mockDeep } from 'vitest-mock-extended';

import { BotMatchNominationsService } from './bot-match-nominations.service';
import { NominationImportService } from './nomination-import.service';
import { NominationStageCheckService } from './nomination-stage-check.service';

describe('NominationImportService', () => {
  let service: NominationImportService;
  let externalSystems: DeepMockProxy<ExternalSystemsService>;
  let competitions: DeepMockProxy<CompetitionsService>;
  let stages: MockProxy<NominationStagesService>;
  let botNominations: MockProxy<BotMatchNominationsService>;
  let stageCheck: MockProxy<NominationStageCheckService>;
  let errorLog: MockProxy<ErrorLogService>;
  let steps: string[];

  beforeEach(async () => {
    steps = [];
    externalSystems = mockDeep<ExternalSystemsService>();
    externalSystems.upsert.mockResolvedValue({
      system: {
        id: 2,
        name: TP_EXTERNAL_SYSTEM.name,
        category: TP_EXTERNAL_SYSTEM.category,
        historyVersion: 1,
        historyPeriod: '',
        createdAt: new Date('2026-12-28T12:00:00Z'),
        updatedAt: new Date('2026-12-28T12:00:00Z'),
      },
      created: false,
    });
    competitions = mockDeep<CompetitionsService>();
    competitions.resolve.mockResolvedValue({ found: true, id: 7 });
    stages = mock<NominationStagesService>();
    stages.openAfterImport.mockImplementation(() => {
      steps.push('open');
      return Promise.resolve(false);
    });
    botNominations = mock<BotMatchNominationsService>();
    botNominations.nominateFrom.mockImplementation(async () => {
      await Promise.resolve();
      steps.push('nominate');
    });
    stageCheck = mock<NominationStageCheckService>();
    stageCheck.check.mockImplementation(() => {
      steps.push('check');
      return Promise.resolve();
    });
    errorLog = mock<ErrorLogService>();
    const moduleRef = await Test.createTestingModule({
      providers: [
        NominationImportService,
        { provide: ExternalSystemsService, useValue: externalSystems },
        { provide: CompetitionsService, useValue: competitions },
        { provide: NominationStagesService, useValue: stages },
        { provide: BotMatchNominationsService, useValue: botNominations },
        { provide: NominationStageCheckService, useValue: stageCheck },
        { provide: ErrorLogService, useValue: errorLog },
      ],
    }).compile();
    service = moduleRef.get(NominationImportService);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('opens the competition with the slug, nominates, then checks the stages', async () => {
    await service.afterImport('s30', []);

    expect(externalSystems.upsert).toHaveBeenCalledWith(TP_EXTERNAL_SYSTEM);
    expect(competitions.resolve).toHaveBeenCalledWith({
      externalSystemId: 2,
      externalId: 's30',
    });
    expect(stages.openAfterImport).toHaveBeenCalledWith(7);
    expect(steps).toEqual(['open', 'nominate', 'check']);
  });

  it.each(['s30', undefined])(
    'nominates from the given matches after an import of %s',
    async (slug) => {
      await service.afterImport(slug, [8, 7]);

      expect(botNominations.nominateFrom.mock.calls).toEqual([
        [[8, 7], { keepMarkWhenClosed: false }],
      ]);
    },
  );

  it('opens nothing when no competition has the slug', async () => {
    competitions.resolve.mockResolvedValue({ found: false });

    await service.afterImport('s30', []);

    expect(stages.openAfterImport).not.toHaveBeenCalled();
    expect(steps).toEqual(['nominate', 'check']);
  });

  it('opens nothing for an import naming no competition', async () => {
    await service.afterImport(undefined, []);

    expect(competitions.resolve).not.toHaveBeenCalled();
    expect(stages.openAfterImport).not.toHaveBeenCalled();
    expect(steps).toEqual(['nominate', 'check']);
  });

  it.each([
    {
      lookup: 'the external system',
      fail: (error: Error) => externalSystems.upsert.mockRejectedValue(error),
    },
    {
      lookup: 'the competition',
      fail: (error: Error) => competitions.resolve.mockRejectedValue(error),
    },
  ])(
    'logs a failure to look up $lookup, opens nothing, still nominates, checks the stages and resolves',
    async ({ fail }) => {
      const error = new Error('db down');
      fail(error);

      await expect(service.afterImport('s30', [])).resolves.toBeUndefined();

      expect(errorLog.logError).toHaveBeenCalledWith(
        expect.anything(),
        'Failed to open nominations after importing s30',
        error,
      );
      expect(stages.openAfterImport).not.toHaveBeenCalled();
      expect(botNominations.nominateFrom).toHaveBeenCalledWith([], {
        keepMarkWhenClosed: true,
      });
      expect(steps).toEqual(['nominate', 'check']);
    },
  );

  it('logs a failure to open, still nominates, checks the stages and resolves', async () => {
    const error = new Error('db down');
    stages.openAfterImport.mockRejectedValue(error);

    await expect(service.afterImport('s30', [])).resolves.toBeUndefined();

    expect(errorLog.logError).toHaveBeenCalledWith(
      expect.anything(),
      'Failed to open nominations after importing s30',
      error,
    );
    expect(botNominations.nominateFrom).toHaveBeenCalledWith([], {
      keepMarkWhenClosed: true,
    });
    expect(steps).toEqual(['nominate', 'check']);
  });

  it('logs the competition it opened', async () => {
    const log = vi
      .spyOn(Logger.prototype, 'log')
      .mockImplementation(() => undefined);
    stages.openAfterImport.mockResolvedValue(true);

    await service.afterImport('s30', []);

    expect(log.mock.calls).toEqual([['Opened nominations for competition 7']]);
  });

  it('logs nothing when the competition was not due', async () => {
    const log = vi
      .spyOn(Logger.prototype, 'log')
      .mockImplementation(() => undefined);

    await service.afterImport('s30', []);

    expect(log).not.toHaveBeenCalled();
  });
});
