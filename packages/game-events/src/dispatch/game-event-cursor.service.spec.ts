import { gameEventCursors } from '@blood-bowl-tracker/db';
import {
  extractFilterValues,
  firstCallArg,
  mockDb,
} from '@blood-bowl-tracker/db/test-helpers';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { GameEventCursorService } from './game-event-cursor.service';
import { GameEventReaderService } from './game-event-reader.service';

describe('GameEventCursorService', () => {
  let service: GameEventCursorService;
  let reader: MockProxy<GameEventReaderService>;

  beforeEach(async () => {
    reader = mock<GameEventReaderService>();
    const moduleRef = await Test.createTestingModule({
      providers: [
        GameEventCursorService,
        { provide: GameEventReaderService, useValue: reader },
      ],
    }).compile();
    service = moduleRef.get(GameEventCursorService);
  });

  describe('read', () => {
    it('returns the stored position without inserting', async () => {
      const { db, chains } = mockDb([{ txId: '900', eventId: 12 }]);
      expect(await service.read(db, 'sub')).toEqual({
        txId: '900',
        eventId: 12,
      });
      expect(chains).toHaveLength(1);
      expect(chains[0].from).toHaveBeenCalledWith(gameEventCursors);
      expect(db.insert).not.toHaveBeenCalled();
      expect(reader.end).not.toHaveBeenCalled();
      expect(extractFilterValues(firstCallArg(chains[0].where))).toBe('sub');
    });

    it("starts a new subscriber at the reader's end of the outbox", async () => {
      const { db, chains } = mockDb([], []);
      reader.end.mockResolvedValue({ txId: '950', eventId: 30 });
      expect(await service.read(db, 'sub')).toEqual({
        txId: '950',
        eventId: 30,
      });
      expect(reader.end).toHaveBeenCalledWith(db);
      expect(db.insert).toHaveBeenCalledWith(gameEventCursors);
      expect(firstCallArg(chains[1].values)).toEqual({
        subscriber: 'sub',
        lastTxId: '950',
        lastEventId: 30,
      });
    });
  });

  describe('advance', () => {
    it('stores both parts of the position', async () => {
      const { db, chains } = mockDb([]);
      await service.advance(db, 'sub', { txId: '960', eventId: 31 });
      expect(db.update).toHaveBeenCalledWith(gameEventCursors);
      expect(firstCallArg(chains[0].set)).toEqual({
        lastTxId: '960',
        lastEventId: 31,
      });
      expect(extractFilterValues(firstCallArg(chains[0].where))).toBe('sub');
    });
  });
});
