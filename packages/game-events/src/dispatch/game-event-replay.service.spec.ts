import type { GameEventGiveUp, GameEventRow } from '@blood-bowl-tracker/db';
import {
  DB,
  gameEventGiveUps,
  gameEvents,
  LockNotAvailableClassifierService,
} from '@blood-bowl-tracker/db';
import {
  extractAllFilterValues,
  firstCallArg,
  mockDb,
  sqlText,
} from '@blood-bowl-tracker/db/test-helpers';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { describe, expect, it, vi } from 'vitest';
import { mock } from 'vitest-mock-extended';

import { GameEventParserService } from '../game-event-parser.service';
import type { StoredGameEvent } from '../game-event-schema';
import {
  GAME_EVENT_GIVE_UP_LOCK_TIMEOUT_MS,
  GameEventGiveUpService,
} from './game-event-give-up.service';
import {
  GameEventReplayService,
  MAX_CONCURRENT_REPLAYS,
} from './game-event-replay.service';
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
 * A freshly compiled service. `rows` is what the locking select returns (or
 * the error it fails with) and
 * `subscribers` the registered list: both must exist before construction,
 * hence a factory rather than `beforeEach`.
 */
async function makeService(
  options: {
    rows?: unknown[] | Error;
    subscribers?: GameEventSubscriber[];
  } = {},
) {
  // The first query is `SET LOCAL lock_timeout`, the second the locking select.
  const { db, chains, transaction } = mockDb(
    [],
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
      // Pure and dependency-free, so the real classifier is used.
      LockNotAvailableClassifierService,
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
    const chain = defined(chains[1]);
    expect(chain.from).toHaveBeenCalledWith(gameEventGiveUps);
    expect(chain.innerJoin).toHaveBeenCalledWith(gameEvents, expect.anything());
    const where = firstCallArg(chain.where);
    expect(extractAllFilterValues(where)).toEqual([3]);
    expect(sqlText(where)).toContain('is null');
    expect(chain.for).toHaveBeenCalledWith('update', {
      of: gameEventGiveUps,
    });
  });

  it('bounds the wait for the row lock to the transaction before locking', async () => {
    const { service, db, chains } = await makeService();

    await service.replay(3);

    const setLocal = vi.mocked(db.execute).mock.calls;
    expect(setLocal).toHaveLength(1);
    expect(sqlText(defined(setLocal[0])[0])).toBe(
      `SET LOCAL lock_timeout = '${GAME_EVENT_GIVE_UP_LOCK_TIMEOUT_MS}ms'`,
    );
    const rowLock = vi.mocked(defined(defined(chains[1]).for));
    const [rowLockOrder] = rowLock.mock.invocationCallOrder;
    expect(vi.mocked(db.execute).mock.invocationCallOrder[0]).toBeLessThan(
      defined(rowLockOrder),
    );
  });

  it('reports busy when the row lock wait times out', async () => {
    const lockTimeout = Object.assign(new Error('failed query'), {
      cause: Object.assign(new Error('lock timeout'), { code: '55P03' }),
    });
    const { service, parser, subscriber, giveUps } = await makeService({
      rows: lockTimeout,
    });

    await expect(service.replay(3)).resolves.toEqual({ kind: 'busy' });

    expect(parser.parse).not.toHaveBeenCalled();
    expect(subscriber.handle).not.toHaveBeenCalled();
    expect(giveUps.resolve).not.toHaveBeenCalled();
  });

  it('propagates a select failure that is not a lock timeout', async () => {
    const { service } = await makeService({
      rows: Object.assign(new Error('failed query'), {
        cause: Object.assign(new Error('deadlock'), { code: '40P01' }),
      }),
    });

    await expect(service.replay(3)).rejects.toThrow('failed query');
  });

  it('does not look for the lock timeout beyond a few causes deep', async () => {
    let error: Error = Object.assign(new Error('deep'), { code: '55P03' });
    for (let depth = 0; depth < 4; depth++) {
      error = Object.assign(new Error(`level ${depth}`), { cause: error });
    }
    const { service } = await makeService({ rows: error });

    await expect(service.replay(3)).rejects.toThrow('level 3');
  });

  it('propagates a select failure with no cause', async () => {
    const { service } = await makeService({ rows: new Error('connection') });

    await expect(service.replay(3)).rejects.toThrow('connection');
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

  it('propagates a failure to resolve', async () => {
    const { service, giveUps } = await makeService();
    giveUps.resolve.mockRejectedValue(new Error('update failed'));

    await expect(service.replay(3)).rejects.toThrow('update failed');
  });
  describe('concurrency cap', () => {
    /** Makes the next `count` transactions wait until `release()`. */
    function blockTransactions(
      transaction: ReturnType<typeof mockDb>['transaction'],
      count: number,
    ) {
      let release = (): void => undefined;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      for (let i = 0; i < count; i++) {
        transaction.mockImplementationOnce(async () => {
          await gate;
          return { kind: 'already-resolved' };
        });
      }
      return release;
    }

    it('reports busy without opening a transaction once the cap of replays is running', async () => {
      const { service, transaction, subscriber } = await makeService();
      const release = blockTransactions(transaction, MAX_CONCURRENT_REPLAYS);
      const running = Array.from({ length: MAX_CONCURRENT_REPLAYS }, () =>
        service.replay(3),
      );

      await expect(service.replay(4)).resolves.toEqual({ kind: 'busy' });

      expect(transaction).toHaveBeenCalledTimes(MAX_CONCURRENT_REPLAYS);
      expect(subscriber.handle).not.toHaveBeenCalled();
      release();
      await Promise.all(running);
    });

    it('accepts a new replay once the running ones have finished', async () => {
      const { service, transaction } = await makeService();
      const release = blockTransactions(transaction, MAX_CONCURRENT_REPLAYS);
      const running = Array.from({ length: MAX_CONCURRENT_REPLAYS }, () =>
        service.replay(3),
      );
      release();
      await Promise.all(running);

      await expect(service.replay(3)).resolves.toMatchObject({
        kind: 'replayed',
      });
    });

    async function expectCapNotLeaked(
      service: GameEventReplayService,
      attempt: () => Promise<unknown>,
    ) {
      for (let i = 0; i < MAX_CONCURRENT_REPLAYS; i++) {
        await attempt().catch(() => undefined);
      }
      await expect(service.replay(3)).resolves.not.toEqual({ kind: 'busy' });
    }

    it('releases its place when the handler throws', async () => {
      const { service, subscriber } = await makeService();
      subscriber.handle.mockRejectedValueOnce(new Error('a'));
      subscriber.handle.mockRejectedValueOnce(new Error('b'));

      await expectCapNotLeaked(service, () => service.replay(3));
    });

    it('releases its place when the lock wait times out', async () => {
      const { service, transaction } = await makeService();
      const timeout = Object.assign(new Error('timeout'), { code: '55P03' });
      transaction.mockRejectedValueOnce(timeout);
      transaction.mockRejectedValueOnce(timeout);

      await expectCapNotLeaked(service, () => service.replay(3));
    });

    it('releases its place when the transaction fails unexpectedly', async () => {
      const { service, transaction } = await makeService();
      transaction.mockRejectedValueOnce(new Error('connection'));
      transaction.mockRejectedValueOnce(new Error('connection'));

      await expectCapNotLeaked(service, () => service.replay(3));
    });
  });
});
