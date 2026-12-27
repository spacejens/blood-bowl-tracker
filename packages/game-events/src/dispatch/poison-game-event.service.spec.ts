import type { GameEventRow } from '@blood-bowl-tracker/db';
import { gameEvents } from '@blood-bowl-tracker/db';
import { firstCallArg, mockDb } from '@blood-bowl-tracker/db/test-helpers';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { defined } from '@blood-bowl-tracker/test-support';
import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { MockInstance } from 'vitest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import type { PoisonGameEventReporter } from './game-event-subscriber';
import { POISON_GAME_EVENT_REPORTER } from './game-event-subscriber';
import { PoisonGameEventService } from './poison-game-event.service';

const row = {
  id: 9,
  type: 'era_ended',
  origin: 'manual',
  payload: { bad: true },
} as unknown as GameEventRow;

describe('PoisonGameEventService', () => {
  let reporter: MockProxy<PoisonGameEventReporter>;
  let errorLog: MockProxy<ErrorLogService>;
  let errorSpy: MockInstance;
  let warnSpy: MockInstance;

  beforeEach(() => {
    reporter = mock<PoisonGameEventReporter>();
    errorSpy = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
    warnSpy = vi
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);
    errorLog = mock<ErrorLogService>();
  });

  async function build(withReporter = true) {
    const moduleRef = await Test.createTestingModule({
      providers: [
        PoisonGameEventService,
        { provide: ErrorLogService, useValue: errorLog },
        ...(withReporter
          ? [{ provide: POISON_GAME_EVENT_REPORTER, useValue: reporter }]
          : []),
      ],
    }).compile();
    return moduleRef.get(PoisonGameEventService);
  }

  it('claims the event, logs an error and reports it', async () => {
    const service = await build();
    const { db, chains } = mockDb([{ id: 9 }]);
    await service.handle(db, { row, reason: 'bad payload' });
    expect(db.update).toHaveBeenCalledWith(gameEvents);
    expect(
      firstCallArg(defined(chains[0]).set) as { poisonReportedAt: unknown },
    ).toEqual({ poisonReportedAt: expect.any(Date) as unknown });
    expect(errorSpy).toHaveBeenCalledWith(
      expect.stringContaining('Poison game event 9'),
    );
    expect(reporter.report).toHaveBeenCalledWith({
      id: 9,
      type: 'era_ended',
      origin: 'manual',
      payload: { bad: true },
      reason: 'bad payload',
    });
  });

  it('does not report an event already reported', async () => {
    const service = await build();
    const { db } = mockDb([]);
    await service.handle(db, { row, reason: 'bad payload' });
    expect(reporter.report).not.toHaveBeenCalled();
    expect(errorSpy).not.toHaveBeenCalled();
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining('Poison game event 9'),
    );
  });

  it('logs a reporter failure without throwing', async () => {
    const service = await build();
    const failure = new Error('discord down');
    reporter.report.mockRejectedValue(failure);
    const { db } = mockDb([{ id: 9 }]);
    await expect(
      service.handle(db, { row, reason: 'bad payload' }),
    ).resolves.toBeUndefined();
    expect(errorLog.logError).toHaveBeenCalledWith(
      expect.anything(),
      'Failed to report poison game event 9',
      failure,
    );
  });

  it('only logs when no reporter is configured', async () => {
    const service = await build(false);
    const { db } = mockDb([{ id: 9 }]);
    await service.handle(db, { row, reason: 'bad payload' });
    expect(errorSpy).toHaveBeenCalledTimes(1);
    expect(errorLog.logError).not.toHaveBeenCalled();
  });
});
