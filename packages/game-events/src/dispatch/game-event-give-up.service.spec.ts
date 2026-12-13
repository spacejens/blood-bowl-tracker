import type { Db } from '@blood-bowl-tracker/db';
import { asc, DB, gameEventGiveUps } from '@blood-bowl-tracker/db';
import {
  extractAllFilterValues,
  firstCallArg,
  mockDb,
  sqlText,
} from '@blood-bowl-tracker/db/test-helpers';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';

import {
  GAME_EVENT_GIVE_UP_ERROR_MAX_LENGTH,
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
      providers: [GameEventGiveUpService, { provide: DB, useValue: db }],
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
      expect(firstCallArg(chains[0].values)).toEqual({
        subscriber: 'bounty-settlement',
        eventId: 12,
        attempts: 4,
        lastError: 'boom',
      });
      expect(chains[0].onConflictDoNothing).toHaveBeenCalledWith({
        target: [gameEventGiveUps.subscriber, gameEventGiveUps.eventId],
      });
      expect(pool.chains).toHaveLength(0);
    });

    it('stores a thrown value that is not an Error as text', async () => {
      const service = await makeService();
      const { db: tx, chains } = mockDb();

      await service.record(tx, { ...giveUp, error: 'nope' });

      expect(firstCallArg(chains[0].values)).toMatchObject({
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

      expect(firstCallArg(chains[0].values)).toMatchObject({
        lastError: 'bad byte',
      });
    });

    it('truncates a long error message', async () => {
      const service = await makeService();
      const { db: tx, chains } = mockDb();
      const long = 'x'.repeat(GAME_EVENT_GIVE_UP_ERROR_MAX_LENGTH + 10);

      await service.record(tx, { ...giveUp, error: new Error(long) });

      expect(firstCallArg(chains[0].values)).toMatchObject({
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

      expect(firstCallArg(chains[0].values)).toMatchObject({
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
    it('resolves an open give-up now and returns true', async () => {
      const { db, chains } = mockDb([{ id: 3 }]);
      const service = await makeService(db);

      await expect(service.resolve(3, 'dismissed')).resolves.toBe(true);

      expect(db.update).toHaveBeenCalledWith(gameEventGiveUps);
      const set = firstCallArg(chains[0].set) as {
        resolvedAt: unknown;
        resolution: unknown;
      };
      expect(set.resolution).toBe('dismissed');
      expect(sqlText(set.resolvedAt)).toBe('now()');
      const where = firstCallArg(chains[0].where);
      expect(extractAllFilterValues(where)).toEqual([3]);
      expect(sqlText(where)).toContain('is null');
    });

    it('returns false for an unknown or already resolved give-up', async () => {
      const { db } = mockDb([]);
      const service = await makeService(db);

      await expect(service.resolve(3, 'retried')).resolves.toBe(false);
    });

    it('runs in the given transaction instead of the pool', async () => {
      const pool = mockDb();
      const service = await makeService(pool.db);
      const tx = mockDb([{ id: 3 }]);

      await expect(service.resolve(3, 'retried', tx.db)).resolves.toBe(true);

      expect(tx.db.update).toHaveBeenCalledWith(gameEventGiveUps);
      expect(pool.chains).toHaveLength(0);
    });
  });

  describe('listUnresolved', () => {
    it('returns the open give-ups, oldest first', async () => {
      const rows = [{ id: 1 }, { id: 2 }];
      const { db, chains } = mockDb(rows);
      const service = await makeService(db);

      await expect(service.listUnresolved()).resolves.toEqual(rows);

      expect(chains[0].from).toHaveBeenCalledWith(gameEventGiveUps);
      expect(sqlText(firstCallArg(chains[0].where))).toContain('is null');
      expect(chains[0].orderBy).toHaveBeenCalledWith(
        asc(gameEventGiveUps.givenUpAt),
        asc(gameEventGiveUps.id),
      );
    });
  });
});
