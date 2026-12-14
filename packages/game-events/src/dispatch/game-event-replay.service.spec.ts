import type { GameEventGiveUp, GameEventRow } from '@blood-bowl-tracker/db';
import { DB, gameEventGiveUps, gameEvents } from '@blood-bowl-tracker/db';
import {
  extractAllFilterValues,
  firstCallArg,
  mockDb,
  sqlText,
} from '@blood-bowl-tracker/db/test-helpers';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';
import { mock } from 'vitest-mock-extended';

import { GameEventParserService } from '../game-event-parser.service';
import type { StoredGameEvent } from '../game-event-schema';
import { GameEventGiveUpService } from './game-event-give-up.service';
import { GameEventReplayService } from './game-event-replay.service';
import type { GameEventSubscriber } from './game-event-subscriber';
import { GAME_EVENT_SUBSCRIBERS } from './game-event-subscriber';

const occurredAt = new Date('2026-12-01T10:00:00.000Z');

const giveUpRow = {
  id: 3,
  subscriber: 'bounty-settlement',
  eventId: 12,
  attempts: 4,
  lastError: 'boom',
  givenUpAt: new Date('2026-12-02T10:00:00.000Z'),
  resolvedAt: null,
  resolution: null,
} as GameEventGiveUp;

const eventRow = {
  id: 12,
  type: 'era_ended',
  origin: 'tp-import',
  occurredAt,
  schemaVersion: 1,
  payload: { eraId: 1 },
  poisonReportedAt: null,
} as GameEventRow;

const storedEvent = {
  id: 12,
  type: 'era_ended',
  origin: 'tp-import',
  occurredAt,
  payload: { eraId: 1 },
} as StoredGameEvent;

const target = { subscriber: 'bounty-settlement', eventId: 12 };

/**
 * A freshly compiled service. `rows` is what the locking select returns and
 * `subscribers` the registered list: both must exist before construction,
 * hence a factory rather than `beforeEach`.
 */
async function makeService(
  options: { rows?: unknown[]; subscribers?: GameEventSubscriber[] } = {},
) {
  const { db, chains, transaction } = mockDb(
    options.rows ?? [{ giveUp: giveUpRow, event: eventRow }],
  );
  const subscriber = mock<GameEventSubscriber>({
    name: 'bounty-settlement',
    eventTypes: ['era_ended'],
  });
  subscriber.handle.mockResolvedValue(undefined);
  const parser = mock<GameEventParserService>();
  parser.parse.mockReturnValue({ ok: true, event: storedEvent });
  const giveUps = mock<GameEventGiveUpService>();
  giveUps.resolve.mockResolvedValue({ id: 3, ...target });
  const errorLog = mock<ErrorLogService>();
  const moduleRef = await Test.createTestingModule({
    providers: [
      GameEventReplayService,
      { provide: DB, useValue: db },
      {
        provide: GAME_EVENT_SUBSCRIBERS,
        useValue: options.subscribers ?? [subscriber],
      },
      { provide: GameEventParserService, useValue: parser },
      { provide: GameEventGiveUpService, useValue: giveUps },
      { provide: ErrorLogService, useValue: errorLog },
    ],
  }).compile();
  return {
    service: moduleRef.get(GameEventReplayService),
    db,
    chains,
    transaction,
    subscriber,
    parser,
    giveUps,
    errorLog,
  };
}

describe('GameEventReplayService', () => {
  it('locks the open give-up with its event in a transaction', async () => {
    const { service, chains, transaction } = await makeService();

    await service.replay(3);

    expect(transaction).toHaveBeenCalledTimes(1);
    expect(chains[0].from).toHaveBeenCalledWith(gameEventGiveUps);
    expect(chains[0].innerJoin).toHaveBeenCalledWith(
      gameEvents,
      expect.anything(),
    );
    const where = firstCallArg(chains[0].where);
    expect(extractAllFilterValues(where)).toEqual([3]);
    expect(sqlText(where)).toContain('is null');
    expect(chains[0].for).toHaveBeenCalledWith('update', {
      of: gameEventGiveUps,
    });
  });

  it('hands the parsed event to the subscriber once and resolves the give-up as retried in the transaction', async () => {
    const { service, db, subscriber, parser, giveUps } = await makeService();

    await expect(service.replay(3)).resolves.toEqual({
      kind: 'replayed',
      ...target,
    });

    expect(parser.parse).toHaveBeenCalledWith(eventRow);
    expect(subscriber.handle).toHaveBeenCalledTimes(1);
    expect(subscriber.handle).toHaveBeenCalledWith(storedEvent);
    expect(giveUps.resolve).toHaveBeenCalledWith(3, 'retried', db);
  });

  it('reports a give-up that is unknown or already resolved', async () => {
    const { service, subscriber, parser, giveUps } = await makeService({
      rows: [],
    });

    await expect(service.replay(3)).resolves.toEqual({
      kind: 'already-resolved',
    });

    expect(parser.parse).not.toHaveBeenCalled();
    expect(subscriber.handle).not.toHaveBeenCalled();
    expect(giveUps.resolve).not.toHaveBeenCalled();
  });

  it('reports a subscriber that is no longer registered', async () => {
    const other = mock<GameEventSubscriber>({
      name: 'other',
      eventTypes: ['era_ended'],
    });
    const { service, parser, giveUps } = await makeService({
      subscribers: [other],
    });

    await expect(service.replay(3)).resolves.toEqual({
      kind: 'unknown-subscriber',
      ...target,
    });

    expect(parser.parse).not.toHaveBeenCalled();
    expect(other.handle).not.toHaveBeenCalled();
    expect(giveUps.resolve).not.toHaveBeenCalled();
  });

  it('reports an event that no longer parses', async () => {
    const { service, parser, subscriber, giveUps } = await makeService();
    parser.parse.mockReturnValue({ ok: false, reason: 'bad payload' });

    await expect(service.replay(3)).resolves.toEqual({
      kind: 'unparseable-event',
      ...target,
      reason: 'bad payload',
    });

    expect(subscriber.handle).not.toHaveBeenCalled();
    expect(giveUps.resolve).not.toHaveBeenCalled();
  });

  it('leaves the give-up open, logs and reports the error when the handler throws', async () => {
    const { service, subscriber, giveUps, errorLog } = await makeService();
    const error = new Error('still broken');
    subscriber.handle.mockRejectedValue(error);

    await expect(service.replay(3)).resolves.toEqual({
      kind: 'failed',
      ...target,
      errorMessage: 'still broken',
    });

    expect(subscriber.handle).toHaveBeenCalledTimes(1);
    expect(giveUps.resolve).not.toHaveBeenCalled();
    expect(errorLog.logError).toHaveBeenCalledWith(
      expect.anything(),
      'Replay of game event 12 to subscriber bounty-settlement failed',
      error,
    );
  });

  it('reports a thrown value that is not an Error as text', async () => {
    const { service, subscriber } = await makeService();
    subscriber.handle.mockRejectedValue('nope');

    await expect(service.replay(3)).resolves.toMatchObject({
      kind: 'failed',
      errorMessage: 'nope',
    });
  });

  it('propagates a failure to resolve, so the transaction rolls back', async () => {
    const { service, giveUps } = await makeService();
    giveUps.resolve.mockRejectedValue(new Error('update failed'));

    await expect(service.replay(3)).rejects.toThrow('update failed');
  });
});
