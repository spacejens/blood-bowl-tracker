import { gameEventCursors } from '@blood-bowl-tracker/db';
import {
  extractFilterValues,
  firstCallArg,
  mockDb,
} from '@blood-bowl-tracker/db/test-helpers';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { GameEventCursorService } from './game-event-cursor.service';
import { GameEventReaderService } from './game-event-reader.service';

describe('GameEventCursorService', () => {
  let service: GameEventCursorService;
  let reader: MockProxy<GameEventReaderService>;
  let errorLog: MockProxy<ErrorLogService>;

  beforeEach(async () => {
    reader = mock<GameEventReaderService>();
    errorLog = mock<ErrorLogService>();
    const moduleRef = await Test.createTestingModule({
      providers: [
        GameEventCursorService,
        { provide: GameEventReaderService, useValue: reader },
        { provide: ErrorLogService, useValue: errorLog },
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
      const chain = defined(chains[0]);
      expect(chain.from).toHaveBeenCalledWith(gameEventCursors);
      expect(db.insert).not.toHaveBeenCalled();
      expect(reader.end).not.toHaveBeenCalled();
      expect(extractFilterValues(firstCallArg(chain.where))).toBe('sub');
    });

    it('logs once per subscriber that its cursor is ahead of this cluster, still returning it', async () => {
      const ahead = { txId: '99999', eventId: 12, ahead: true };
      const { db } = mockDb([ahead], [ahead], [{ ...ahead }]);

      expect(await service.read(db, 'sub')).toEqual({
        txId: '99999',
        eventId: 12,
      });
      await service.read(db, 'sub');
      await service.read(db, 'other');

      expect(errorLog.logError).toHaveBeenCalledTimes(2);
      expect(errorLog.logError).toHaveBeenNthCalledWith(
        1,
        expect.anything(),
        expect.stringContaining("'sub'"),
        expect.any(Error),
      );
      expect(errorLog.logError).toHaveBeenNthCalledWith(
        2,
        expect.anything(),
        expect.stringContaining("'other'"),
        expect.any(Error),
      );
      expect(errorLog.logError).toHaveBeenCalledWith(
        expect.anything(),
        expect.stringContaining('cluster'),
        expect.any(Error),
      );
    });

    it('does not log for a cursor within this cluster', async () => {
      const { db } = mockDb([{ txId: '900', eventId: 12, ahead: false }]);
      await service.read(db, 'sub');
      expect(errorLog.logError).not.toHaveBeenCalled();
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
      expect(firstCallArg(defined(chains[1]).values)).toEqual({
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
      const chain = defined(chains[0]);
      expect(firstCallArg(chain.set)).toEqual({
        lastTxId: '960',
        lastEventId: 31,
      });
      expect(extractFilterValues(firstCallArg(chain.where))).toBe('sub');
    });
  });
});
