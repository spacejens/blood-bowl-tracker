import type { Db } from '@blood-bowl-tracker/db';
import {
  DB,
  gameEventCursors,
  gameEventGiveUps,
  gameEvents,
} from '@blood-bowl-tracker/db';
import {
  extractAllFilterValues,
  extractFilterValues,
  firstCallArg,
  mockDb,
  sqlText,
} from '@blood-bowl-tracker/db/test-helpers';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import {
  GAME_EVENT_RETENTION_DAYS,
  GameEventPrunerService,
  PRUNE_BATCH_SIZE,
} from './game-event-pruner.service';
import { GameEventReaderService } from './game-event-reader.service';
import type { GameEventSubscriber } from './game-event-subscriber';
import { GAME_EVENT_SUBSCRIBERS } from './game-event-subscriber';

const subscriber = (name: string): GameEventSubscriber => ({
  name,
  eventTypes: ['era_ended'],
  handle: () => Promise.resolve(),
});

const ids = (count: number, from = 1) =>
  Array.from({ length: count }, (_, i) => ({ id: from + i }));

const END = { txId: '990', eventId: 77 };

interface Setup {
  db: Db;
  subscribers?: GameEventSubscriber[];
}

describe('GameEventPrunerService', () => {
  let reader: MockProxy<GameEventReaderService>;

  async function makeService(setup: Setup): Promise<GameEventPrunerService> {
    reader = mock<GameEventReaderService>();
    reader.end.mockResolvedValue(END);
    const moduleRef = await Test.createTestingModule({
      providers: [
        GameEventPrunerService,
        { provide: DB, useValue: setup.db },
        {
          provide: GAME_EVENT_SUBSCRIBERS,
          useValue: setup.subscribers ?? [subscriber('a'), subscriber('b')],
        },
        { provide: GameEventReaderService, useValue: reader },
      ],
    }).compile();
    return moduleRef.get(GameEventPrunerService);
  }

  it('prunes nothing, without a query, when no subscriber is registered', async () => {
    const { db, chains, transaction } = mockDb();
    const service = await makeService({ db, subscribers: [] });

    expect(await service.prune()).toBe(0);

    expect(chains).toHaveLength(0);
    expect(transaction).not.toHaveBeenCalled();
  });

  it('reads the cursors of the registered subscribers only', async () => {
    const { db, chains } = mockDb([]);
    const service = await makeService({ db });

    await service.prune();

    const chain = defined(chains[0]);
    expect(chain.from).toHaveBeenCalledWith(gameEventCursors);
    expect(extractFilterValues(firstCallArg(chain.where))).toEqual(['a', 'b']);
  });

  it('prunes nothing while a registered subscriber has no cursor yet', async () => {
    const { db, chains, transaction } = mockDb([{ txId: '900', eventId: 12 }]);
    const service = await makeService({ db });

    expect(await service.prune()).toBe(0);

    expect(chains).toHaveLength(1);
    expect(transaction).not.toHaveBeenCalled();
  });

  it('selects up to a batch of eligible events below the lowest cursor', async () => {
    const { db, chains, transaction } = mockDb(
      [
        { txId: '900', eventId: 12 },
        { txId: '950', eventId: 40 },
      ],
      [],
    );
    const service = await makeService({ db });

    expect(await service.prune()).toBe(0);

    expect(transaction).toHaveBeenCalledTimes(1);
    expect(defined(chains[0]).orderBy).toHaveBeenCalledTimes(1);
    expect(reader.end).toHaveBeenCalledWith(db);
    const select = defined(chains[1]);
    expect(select.from).toHaveBeenCalledWith(gameEvents);
    expect(select.limit).toHaveBeenCalledWith(PRUNE_BATCH_SIZE);
    const where = firstCallArg(select.where);
    expect(extractAllFilterValues(where)).toEqual(
      expect.arrayContaining([12, END.eventId, GAME_EVENT_RETENTION_DAYS]),
    );
    const text = sqlText(where);
    expect(text).toContain('<=');
    expect(text).toContain('pg_snapshot_xmin(pg_current_snapshot())');
    expect(text).toContain('now()');
    expect(text).toContain('not exists');
    expect(text).toContain('is null');
    expect(db.delete).not.toHaveBeenCalled();
  });

  it('deletes the resolved give-ups of the selected events, then the events', async () => {
    const { db, chains } = mockDb(
      [
        { txId: '900', eventId: 12 },
        { txId: '950', eventId: 40 },
      ],
      ids(3),
      [],
      ids(3),
    );
    const service = await makeService({ db });

    expect(await service.prune()).toBe(3);

    expect(db.delete).toHaveBeenNthCalledWith(1, gameEventGiveUps);
    expect(db.delete).toHaveBeenNthCalledWith(2, gameEvents);
    const giveUpDelete = defined(chains[2]);
    expect(extractAllFilterValues(firstCallArg(giveUpDelete.where))).toEqual([
      1, 2, 3,
    ]);
    expect(sqlText(firstCallArg(giveUpDelete.where))).toContain('is not null');
    expect(extractFilterValues(firstCallArg(defined(chains[3]).where))).toEqual(
      [1, 2, 3],
    );
  });

  it('runs batches in their own transactions until one deletes less than a batch', async () => {
    const cursors = [
      { txId: '900', eventId: 12 },
      { txId: '950', eventId: 40 },
    ];
    const { db, transaction } = mockDb(
      cursors,
      ids(PRUNE_BATCH_SIZE),
      [],
      ids(PRUNE_BATCH_SIZE),
      ids(2, PRUNE_BATCH_SIZE + 1),
      [],
      ids(2, PRUNE_BATCH_SIZE + 1),
    );
    const service = await makeService({ db });

    expect(await service.prune()).toBe(PRUNE_BATCH_SIZE + 2);

    expect(transaction).toHaveBeenCalledTimes(2);
    expect(reader.end).toHaveBeenCalledTimes(2);
  });

  it('propagates a failing batch, so the next run retries', async () => {
    const { db, transaction } = mockDb([
      { txId: '900', eventId: 12 },
      { txId: '950', eventId: 40 },
    ]);
    const error = new Error('restrict violation');
    transaction.mockRejectedValueOnce(error);
    const service = await makeService({ db });

    await expect(service.prune()).rejects.toBe(error);
  });
});
