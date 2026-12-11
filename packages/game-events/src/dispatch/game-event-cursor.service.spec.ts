import { gameEventCursors, gameEvents } from '@blood-bowl-tracker/db';
import {
  extractFilterValues,
  firstCallArg,
  mockDb,
} from '@blood-bowl-tracker/db/test-helpers';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';

import { GameEventCursorService } from './game-event-cursor.service';

describe('GameEventCursorService', () => {
  async function build() {
    const moduleRef = await Test.createTestingModule({
      providers: [GameEventCursorService],
    }).compile();
    return moduleRef.get(GameEventCursorService);
  }

  describe('read', () => {
    it('returns the stored position without inserting', async () => {
      const service = await build();
      const { db, chains } = mockDb([{ lastEventId: 12 }]);
      expect(await service.read(db, 'sub')).toBe(12);
      expect(chains).toHaveLength(1);
      expect(db.insert).not.toHaveBeenCalled();
      expect(db.select).toHaveBeenCalledTimes(1);
      expect(extractFilterValues(firstCallArg(chains[0].where))).toBe('sub');
    });

    it('starts a new subscriber at the end of the outbox', async () => {
      const service = await build();
      const { db, chains } = mockDb([], [{ maxId: 30 }], []);
      expect(await service.read(db, 'sub')).toBe(30);
      expect(chains[1].from).toHaveBeenCalledWith(gameEvents);
      expect(db.insert).toHaveBeenCalledWith(gameEventCursors);
      expect(firstCallArg(chains[2].values)).toEqual({
        subscriber: 'sub',
        lastEventId: 30,
      });
    });

    it('starts a new subscriber at 0 when the outbox is empty', async () => {
      const service = await build();
      const { db, chains } = mockDb([], [{ maxId: null }], []);
      expect(await service.read(db, 'sub')).toBe(0);
      expect(firstCallArg(chains[2].values)).toEqual({
        subscriber: 'sub',
        lastEventId: 0,
      });
    });
  });

  describe('advance', () => {
    it('updates the subscriber cursor row', async () => {
      const service = await build();
      const { db, chains } = mockDb([]);
      await service.advance(db, 'sub', 31);
      expect(db.update).toHaveBeenCalledWith(gameEventCursors);
      expect(firstCallArg(chains[0].set)).toEqual({ lastEventId: 31 });
      expect(extractFilterValues(firstCallArg(chains[0].where))).toBe('sub');
    });
  });
});
