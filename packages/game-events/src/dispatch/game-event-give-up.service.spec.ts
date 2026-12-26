import type { Db } from '@blood-bowl-tracker/db';
import {
  asc,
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
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { describe, expect, it, vi } from 'vitest';

import {
  GAME_EVENT_GIVE_UP_ERROR_MAX_LENGTH,
  GAME_EVENT_GIVE_UP_LOCK_TIMEOUT_MS,
  GameEventGiveUpService,
} from './game-event-give-up.service';

const giveUp = {
  subscriber: 'bounty-settlement',
  eventId: 12,
  attempts: 4,
  error: new Error('boom'),
};

describe('GameEventGiveUpService', () => {
  async function makeService(db: Db = mockDb().db) {
    const moduleRef = await Test.createTestingModule({
      providers: [
        GameEventGiveUpService,
        // Pure and dependency-free, so the real classifier is used.
        LockNotAvailableClassifierService,
        { provide: DB, useValue: db },
      ],
    }).compile();
    return moduleRef.get(GameEventGiveUpService);
  }

  describe('record', () => {
    it('inserts the give-up in the given transaction and ignores a repeat', async () => {
      const pool = mockDb();
      const service = await makeService(pool.db);
      const { db: tx, chains } = mockDb();

      await service.record(tx, giveUp);

      expect(tx.insert).toHaveBeenCalledWith(gameEventGiveUps);
      const chain = defined(chains[0]);
      expect(firstCallArg(chain.values)).toEqual({
        subscriber: 'bounty-settlement',
        eventId: 12,
        attempts: 4,
        lastError: 'boom',
      });
      expect(chain.onConflictDoNothing).toHaveBeenCalledWith({
        target: [gameEventGiveUps.subscriber, gameEventGiveUps.eventId],
      });
      expect(pool.chains).toHaveLength(0);
    });

    it('stores a thrown value that is not an Error as text', async () => {
      const service = await makeService();
      const { db: tx, chains } = mockDb();

      await service.record(tx, { ...giveUp, error: 'nope' });

      expect(firstCallArg(defined(chains[0]).values)).toMatchObject({
        lastError: 'nope',
      });
    });

    it('drops NUL characters, which a Postgres text column cannot store', async () => {
      const service = await makeService();
      const { db: tx, chains } = mockDb();

      await service.record(tx, {
        ...giveUp,
        error: new Error('bad\u0000 byte\u0000'),
      });

      expect(firstCallArg(defined(chains[0]).values)).toMatchObject({
        lastError: 'bad byte',
      });
    });

    it('truncates a long error message', async () => {
      const service = await makeService();
      const { db: tx, chains } = mockDb();
      const long = 'x'.repeat(GAME_EVENT_GIVE_UP_ERROR_MAX_LENGTH + 10);

      await service.record(tx, { ...giveUp, error: new Error(long) });

      expect(firstCallArg(defined(chains[0]).values)).toMatchObject({
        lastError: 'x'.repeat(GAME_EVENT_GIVE_UP_ERROR_MAX_LENGTH),
      });
    });

    it('keeps a message exactly at the limit whole and never splits a character', async () => {
      const service = await makeService();
      const { db: tx, chains } = mockDb();
      const prefix = 'x'.repeat(GAME_EVENT_GIVE_UP_ERROR_MAX_LENGTH - 1);

      await service.record(tx, {
        ...giveUp,
        error: new Error(`${prefix}😀😀`),
      });

      expect(firstCallArg(defined(chains[0]).values)).toMatchObject({
        lastError: `${prefix}😀`,
      });
    });

    it('propagates an insert failure', async () => {
      const service = await makeService();
      const { db: tx } = mockDb(new Error('insert failed'));

      await expect(service.record(tx, giveUp)).rejects.toThrow('insert failed');
    });
  });

  describe('resolve', () => {
    const resolvedRow = { id: 3, subscriber: 'bounty-settlement', eventId: 12 };

    it('resolves an open give-up now and returns its subscriber and event', async () => {
      const { db, chains } = mockDb([resolvedRow]);
      const service = await makeService(db);

      await expect(service.resolve(3, 'dismissed')).resolves.toEqual(
        resolvedRow,
      );

      expect(db.update).toHaveBeenCalledWith(gameEventGiveUps);
      const chain = defined(chains[0]);
      const set = firstCallArg(chain.set) as {
        resolvedAt: unknown;
        resolution: unknown;
      };
      expect(set.resolution).toBe('dismissed');
      expect(sqlText(set.resolvedAt)).toBe('now()');
      const where = firstCallArg(chain.where);
      expect(extractAllFilterValues(where)).toEqual([3]);
      expect(sqlText(where)).toContain('is null');
      expect(chain.returning).toHaveBeenCalledWith({
        id: gameEventGiveUps.id,
        subscriber: gameEventGiveUps.subscriber,
        eventId: gameEventGiveUps.eventId,
      });
    });

    it('returns undefined for an unknown or already resolved give-up', async () => {
      const { db } = mockDb([]);
      const service = await makeService(db);

      await expect(service.resolve(3, 'retried')).resolves.toBeUndefined();
    });

    it('runs in the given transaction instead of the pool', async () => {
      const pool = mockDb();
      const service = await makeService(pool.db);
      const tx = mockDb([resolvedRow]);

      await expect(service.resolve(3, 'retried', tx.db)).resolves.toEqual(
        resolvedRow,
      );

      expect(tx.db.update).toHaveBeenCalledWith(gameEventGiveUps);
      expect(pool.chains).toHaveLength(0);
    });
  });

  describe('resolveBounded', () => {
    const resolvedRow = { id: 3, subscriber: 'bounty-settlement', eventId: 12 };
    const lockTimeout = Object.assign(new Error('failed query'), {
      cause: Object.assign(new Error('lock timeout'), { code: '55P03' }),
    });

    it('bounds the lock wait to the transaction, then resolves like resolve', async () => {
      // The first query is `SET LOCAL lock_timeout`, the second the update.
      const { db, chains, transaction } = mockDb([], [resolvedRow]);
      const service = await makeService(db);

      await expect(service.resolveBounded(3, 'dismissed')).resolves.toEqual({
        kind: 'resolved',
        giveUp: resolvedRow,
      });

      expect(transaction).toHaveBeenCalledTimes(1);
      const setLocal = vi.mocked(db.execute).mock.calls;
      expect(setLocal).toHaveLength(1);
      expect(sqlText(defined(setLocal[0])[0])).toBe(
        `SET LOCAL lock_timeout = '${GAME_EVENT_GIVE_UP_LOCK_TIMEOUT_MS}ms'`,
      );
      expect(db.update).toHaveBeenCalledWith(gameEventGiveUps);
      expect(vi.mocked(db.execute).mock.invocationCallOrder[0]).toBeLessThan(
        defined(vi.mocked(db.update).mock.invocationCallOrder[0]),
      );
      expect(firstCallArg(defined(chains[1]).set)).toMatchObject({
        resolution: 'dismissed',
      });
    });

    it('reports a give-up that is unknown or already resolved as not open', async () => {
      const { db } = mockDb([], []);
      const service = await makeService(db);

      await expect(service.resolveBounded(3, 'dismissed')).resolves.toEqual({
        kind: 'not-open',
      });
    });

    it('reports busy when the lock wait times out, including in a cause', async () => {
      const { db } = mockDb([], lockTimeout);
      const service = await makeService(db);

      await expect(service.resolveBounded(3, 'dismissed')).resolves.toEqual({
        kind: 'busy',
      });
    });

    it('reports busy when the timeout is raised by the transaction itself', async () => {
      const { db, transaction } = mockDb();
      transaction.mockRejectedValue(
        Object.assign(new Error('timeout'), { code: '55P03' }),
      );
      const service = await makeService(db);

      await expect(service.resolveBounded(3, 'dismissed')).resolves.toEqual({
        kind: 'busy',
      });
    });

    it('rethrows an error that is not a lock timeout', async () => {
      const { db } = mockDb(
        [],
        Object.assign(new Error('failed query'), {
          cause: Object.assign(new Error('deadlock'), { code: '40P01' }),
        }),
      );
      const service = await makeService(db);

      await expect(service.resolveBounded(3, 'dismissed')).rejects.toThrow(
        'failed query',
      );
    });
  });

  describe('listUnresolved', () => {
    it('returns the open give-ups with their event details, oldest first', async () => {
      const rows = [{ id: 1 }, { id: 2 }];
      const { db, chains } = mockDb(rows);
      const service = await makeService(db);

      await expect(service.listUnresolved()).resolves.toEqual(rows);

      expect(db.select).toHaveBeenCalledWith(
        expect.objectContaining({
          id: gameEventGiveUps.id,
          subscriber: gameEventGiveUps.subscriber,
          lastError: gameEventGiveUps.lastError,
          eventType: gameEvents.type,
          eventOrigin: gameEvents.origin,
          eventOccurredAt: gameEvents.occurredAt,
        }),
      );
      const chain = defined(chains[0]);
      expect(chain.from).toHaveBeenCalledWith(gameEventGiveUps);
      expect(chain.innerJoin).toHaveBeenCalledWith(
        gameEvents,
        expect.anything(),
      );
      expect(sqlText(firstCallArg(chain.where))).toContain('is null');
      expect(chain.orderBy).toHaveBeenCalledWith(
        asc(gameEventGiveUps.givenUpAt),
        asc(gameEventGiveUps.id),
      );
    });
  });
});
