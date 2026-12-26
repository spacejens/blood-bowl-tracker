import type { Db, GameEventGiveUp } from '@blood-bowl-tracker/db';
import {
  DB,
  eq,
  gameEventCursors,
  gameEventGiveUps,
  gameEvents,
  LockNotAvailableClassifierService,
  sql,
} from '@blood-bowl-tracker/db';
import {
  closeTestDb,
  resetGameDataTables,
} from '@blood-bowl-tracker/db/test-helpers';
import type {
  GameEventSubscriber,
  PoisonGameEvent,
  PoisonGameEventReporter,
  StoredGameEvent,
} from '@blood-bowl-tracker/game-events';
import {
  GAME_EVENT_LOCK_CLASS_ID,
  GAME_EVENT_SUBSCRIBERS,
  GameEventCursorService,
  GameEventDispatcherService,
  GameEventGiveUpService,
  GameEventParserService,
  GameEventReaderService,
  GameEventRetryStateService,
  GameEventSubscriberLockService,
  MAX_HANDLER_ATTEMPTS,
  POISON_GAME_EVENT_REPORTER,
  PoisonGameEventService,
} from '@blood-bowl-tracker/game-events';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import type { Mock } from 'vitest';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import { connectTestDb, insertOne } from './e2e-database';

const POISON_PAYLOAD = { notAnEraId: true };

/**
 * A recording subscriber. Its handler is a spy so a test can inspect the
 * events it received; `eventTypes` defaults to `era_ended`.
 */
type Handle = (event: StoredGameEvent) => Promise<void>;
type Recorder = GameEventSubscriber & { handle: Mock<Handle> };

function recorder(name: string, overrides: Partial<Recorder> = {}): Recorder {
  return {
    name,
    eventTypes: ['era_ended'],
    handle: vi.fn<Handle>().mockResolvedValue(undefined),
    ...overrides,
  };
}

describe('Game event dispatcher (real Postgres)', () => {
  let db: Db;
  let reporter: { report: Mock<PoisonGameEventReporter['report']> };

  beforeAll(async () => {
    db = await connectTestDb();
  });

  afterAll(async () => {
    await closeTestDb(db);
  });

  beforeEach(async () => {
    await resetGameDataTables(db);
    reporter = {
      report: vi
        .fn<PoisonGameEventReporter['report']>()
        .mockResolvedValue(undefined),
    };
  });

  /** A dispatcher with the real dispatch services over the real database. */
  async function makeDispatcher(
    subscribers: GameEventSubscriber[],
  ): Promise<GameEventDispatcherService> {
    const poisonReporter: PoisonGameEventReporter = reporter;
    const moduleRef = await Test.createTestingModule({
      providers: [
        GameEventDispatcherService,
        GameEventSubscriberLockService,
        GameEventCursorService,
        GameEventReaderService,
        GameEventRetryStateService,
        GameEventGiveUpService,
        LockNotAvailableClassifierService,
        GameEventParserService,
        PoisonGameEventService,
        ErrorLogService,
        { provide: DB, useValue: db },
        { provide: GAME_EVENT_SUBSCRIBERS, useValue: subscribers },
        { provide: POISON_GAME_EVENT_REPORTER, useValue: poisonReporter },
      ],
    }).compile();
    return moduleRef.get(GameEventDispatcherService);
  }

  async function publish(
    type: 'era_ended' | 'player_killed',
    payload: unknown,
  ): Promise<number> {
    const row = await insertOne(
      db
        .insert(gameEvents)
        .values({ type, origin: 'tp-import', schemaVersion: 1, payload })
        .returning({ id: gameEvents.id }),
    );
    return row.id;
  }

  const publishEra = (eraId: number) => publish('era_ended', { eraId });

  interface Position {
    txId: string;
    eventId: number;
  }

  /** Before every event: where a subscriber created on an empty table starts. */
  const START: Position = { txId: '0', eventId: 0 };

  async function cursorOf(name: string): Promise<Position | undefined> {
    const [row] = await db
      .select({
        txId: gameEventCursors.lastTxId,
        eventId: gameEventCursors.lastEventId,
      })
      .from(gameEventCursors)
      .where(eq(gameEventCursors.subscriber, name));
    return row;
  }

  /** The delivery-order position of a stored event. */
  async function positionOf(eventId: number): Promise<Position> {
    const rows = await db
      .select({ txId: gameEvents.txId, eventId: gameEvents.id })
      .from(gameEvents)
      .where(eq(gameEvents.id, eventId));
    return defined(rows[0]);
  }

  interface OpenTransaction {
    /** Resolves once the transaction holds its transaction id. */
    txIdTaken: Promise<void>;
    /** Lets a transaction opened with `takeTxIdFirst` insert its event. */
    insert: () => void;
    /** The inserted event's id. */
    inserted: Promise<number>;
    commit: () => Promise<void>;
  }

  /**
   * Inserts an `era_ended` event in a transaction on `producer` and keeps
   * that transaction open until `commit` is called. With `takeTxIdFirst`
   * the transaction takes its transaction id at once but inserts only when
   * `insert` is called, so a later transaction can draw a lower event id.
   */
  function openTransactionWithEvent(
    producer: Db,
    options: { eraId: number; takeTxIdFirst?: boolean },
  ): OpenTransaction {
    const signal = <T = void>() => {
      let resolve: (value: T) => void = () => undefined;
      const promise = new Promise<T>((r) => {
        resolve = r;
      });
      return { promise, resolve };
    };
    const txIdTaken = signal();
    const insertGate = signal();
    const inserted = signal<number>();
    const commitGate = signal();
    if (options.takeTxIdFirst !== true) {
      insertGate.resolve();
    }
    const done = producer.transaction(async (tx) => {
      await tx.execute(sql`select pg_current_xact_id()`);
      txIdTaken.resolve();
      await insertGate.promise;
      const row = await insertOne(
        tx
          .insert(gameEvents)
          .values({
            type: 'era_ended',
            origin: 'tp-import',
            schemaVersion: 1,
            payload: { eraId: options.eraId },
          })
          .returning({ id: gameEvents.id }),
      );
      inserted.resolve(row.id);
      await commitGate.promise;
    });
    return {
      txIdTaken: txIdTaken.promise,
      insert: insertGate.resolve,
      inserted: inserted.promise,
      commit: async () => {
        insertGate.resolve();
        commitGate.resolve();
        await done;
      },
    };
  }

  const handledIds = (subscriber: Recorder) =>
    subscriber.handle.mock.calls.map(([event]) => event.id);

  it('starts a new subscriber at the end of the table, delivering nothing older', async () => {
    const before = await publishEra(1);
    const subscriber = recorder('recorder');
    const dispatcher = await makeDispatcher([subscriber]);

    await dispatcher.pollAll();

    expect(subscriber.handle).not.toHaveBeenCalled();
    expect(await cursorOf('recorder')).toEqual(await positionOf(before));
  });

  it('delivers later events in order and leaves the cursor on the last one', async () => {
    await publishEra(1);
    const subscriber = recorder('recorder');
    const dispatcher = await makeDispatcher([subscriber]);
    await dispatcher.pollAll();

    const ids = [await publishEra(2), await publishEra(3), await publishEra(4)];
    await dispatcher.pollAll();

    expect(handledIds(subscriber)).toEqual(ids);
    expect(await cursorOf('recorder')).toEqual(
      await positionOf(defined(ids[2])),
    );
  });

  it('keeps an independent cursor per subscriber and filters by event type', async () => {
    const eras = recorder('eras');
    const kills = recorder('kills', { eventTypes: ['player_killed'] });
    const dispatcher = await makeDispatcher([eras, kills]);
    await dispatcher.pollAll();

    const eraId = await publishEra(2);
    const killId = await publish('player_killed', { playerId: 1, matchId: 1 });
    await dispatcher.pollAll();

    expect(handledIds(eras)).toEqual([eraId]);
    expect(eras.handle).toHaveBeenCalledTimes(1);
    expect(kills.handle).toHaveBeenCalledTimes(1);
    expect(handledIds(kills)).toEqual([killId]);
    expect(await cursorOf('eras')).toEqual(await positionOf(eraId));
    expect(await cursorOf('kills')).toEqual(await positionOf(killId));
  });

  it('does not deliver while another connection holds the subscriber lock', async () => {
    const subscriber = recorder('recorder');
    const dispatcher = await makeDispatcher([subscriber]);
    await dispatcher.pollAll();
    const id = await publishEra(2);

    await db.transaction(async (tx) => {
      await tx.execute(
        sql`select pg_advisory_xact_lock(${GAME_EVENT_LOCK_CLASS_ID}, hashtext('recorder'))`,
      );
      await dispatcher.pollAll();
    });
    expect(subscriber.handle).not.toHaveBeenCalled();
    expect(await cursorOf('recorder')).toEqual(START);

    await dispatcher.pollAll();
    expect(handledIds(subscriber)).toEqual([id]);
  });

  it('delivers each event once when two dispatcher instances poll at the same time', async () => {
    const seen: number[] = [];
    let inFlight = 0;
    let maxInFlight = 0;
    const slow = () =>
      recorder('recorder', {
        handle: vi.fn<Handle>(async (event) => {
          seen.push(event.id);
          inFlight += 1;
          maxInFlight = Math.max(maxInFlight, inFlight);
          await new Promise<void>((resolve) => setTimeout(resolve, 30));
          inFlight -= 1;
        }),
      });
    const first = await makeDispatcher([slow()]);
    const second = await makeDispatcher([slow()]);
    // Spying keeps the real lock; it only records what each attempt returned.
    const tryLock = vi.spyOn(
      GameEventSubscriberLockService.prototype,
      'tryLock',
    );
    try {
      await first.pollAll();
      const ids = [
        await publishEra(1),
        await publishEra(2),
        await publishEra(3),
        await publishEra(4),
      ];

      for (let round = 0; round < 3; round++) {
        await Promise.all([first.pollAll(), second.pollAll()]);
      }

      expect([...seen].sort((a, b) => a - b)).toEqual(ids);
      expect(maxInFlight).toBe(1);
      const outcomes = await Promise.all(
        tryLock.mock.results.map((result) => result.value as Promise<boolean>),
      );
      expect(
        outcomes.filter((locked) => !locked).length,
      ).toBeGreaterThanOrEqual(1);
      expect(await cursorOf('recorder')).toEqual(
        await positionOf(defined(ids[3])),
      );
    } finally {
      tryLock.mockRestore();
    }
  });

  it('retries a failing handler, then gives up and moves the cursor past the event', async () => {
    const failing = recorder('failing', {
      handle: vi
        .fn<Handle>()
        .mockRejectedValueOnce(new Error('boom'))
        .mockRejectedValueOnce(new Error('boom'))
        .mockRejectedValueOnce(new Error('boom'))
        .mockRejectedValueOnce(new Error('boom')),
    });
    const dispatcher = await makeDispatcher([failing]);
    await dispatcher.pollAll();
    const stuck = await publishEra(2);

    await dispatcher.pollAll();
    expect(await cursorOf('failing')).toEqual(START);

    for (let poll = 0; poll < 40; poll++) {
      if ((await cursorOf('failing'))?.eventId === stuck) {
        break;
      }
      await dispatcher.pollAll();
    }
    expect(failing.handle).toHaveBeenCalledTimes(MAX_HANDLER_ATTEMPTS);
    expect(await cursorOf('failing')).toEqual(await positionOf(stuck));

    const next = await publishEra(3);
    await dispatcher.pollAll();
    expect(handledIds(failing).at(-1)).toBe(next);
    expect(await cursorOf('failing')).toEqual(await positionOf(next));
  });

  it('records one give-up for an event a subscriber gave up on, and keeps that event from being deleted', async () => {
    const failing = recorder('failing', {
      handle: vi.fn<Handle>().mockRejectedValue(new Error('boom')),
    });
    const dispatcher = await makeDispatcher([failing]);
    await dispatcher.pollAll();
    const stuck = await publishEra(2);

    for (let poll = 0; poll < 40; poll++) {
      if ((await cursorOf('failing'))?.eventId === stuck) {
        break;
      }
      await dispatcher.pollAll();
    }

    expect(await cursorOf('failing')).toEqual(await positionOf(stuck));
    expect(await db.select().from(gameEventGiveUps)).toEqual([
      expect.objectContaining<Partial<GameEventGiveUp>>({
        subscriber: 'failing',
        eventId: stuck,
        attempts: MAX_HANDLER_ATTEMPTS,
        lastError: 'boom',
        resolvedAt: null,
        resolution: null,
      }),
    ]);
    const deletion: unknown = await db
      .delete(gameEvents)
      .where(eq(gameEvents.id, stuck))
      .then(
        () => 'deleted',
        (error: unknown) => error,
      );
    expect(deletion).toMatchObject({ cause: { code: '23001' } });
  });

  it('ignores a repeated give-up and resolves a give-up only once', async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [
        GameEventGiveUpService,
        LockNotAvailableClassifierService,
        { provide: DB, useValue: db },
      ],
    }).compile();
    const giveUps = moduleRef.get(GameEventGiveUpService);
    const eventId = await publishEra(1);
    const giveUp = {
      subscriber: 'failing',
      eventId,
      attempts: MAX_HANDLER_ATTEMPTS,
      error: new Error('boom'),
    };

    await giveUps.record(db, giveUp);
    await giveUps.record(db, { ...giveUp, error: new Error('again') });

    const open = await giveUps.listUnresolved();
    expect(open).toHaveLength(1);
    const first = defined(open[0]);
    expect(first).toMatchObject({
      lastError: 'boom',
      eventType: 'era_ended',
      eventOrigin: 'tp-import',
    });
    expect(first.eventOccurredAt).toBeInstanceOf(Date);
    expect(await giveUps.resolve(first.id, 'dismissed')).toEqual({
      id: first.id,
      subscriber: 'failing',
      eventId,
    });
    expect(await giveUps.resolve(first.id, 'retried')).toBeUndefined();
    expect(await giveUps.listUnresolved()).toEqual([]);
    const resolved = defined((await db.select().from(gameEventGiveUps))[0]);
    expect(resolved.resolution).toBe('dismissed');
    expect(resolved.resolvedAt).toBeInstanceOf(Date);
  });

  it('does not deliver past an event whose transaction is still open', async () => {
    const subscriber = recorder('recorder');
    const dispatcher = await makeDispatcher([subscriber]);
    await dispatcher.pollAll();
    const producer = await connectTestDb();
    const a = openTransactionWithEvent(producer, { eraId: 1 });
    try {
      const aId = await a.inserted;
      const bId = await publishEra(2);
      expect(bId).toBeGreaterThan(aId);

      await dispatcher.pollAll();
      expect(subscriber.handle).not.toHaveBeenCalled();

      await a.commit();
      await dispatcher.pollAll();

      expect(handledIds(subscriber)).toEqual([aId, bId]);
      expect(await cursorOf('recorder')).toEqual(await positionOf(bId));
    } finally {
      await a.commit().catch(() => undefined);
      await closeTestDb(producer);
    }
  });

  it('delivers in (tx_id, id) order when an older transaction commits a higher id', async () => {
    const subscriber = recorder('recorder');
    const dispatcher = await makeDispatcher([subscriber]);
    await dispatcher.pollAll();
    const producer = await connectTestDb();
    const a = openTransactionWithEvent(producer, {
      eraId: 1,
      takeTxIdFirst: true,
    });
    try {
      await a.txIdTaken;
      const bId = await publishEra(2);
      a.insert();
      const aId = await a.inserted;
      expect(aId).toBeGreaterThan(bId);

      await dispatcher.pollAll();
      expect(subscriber.handle).not.toHaveBeenCalled();

      await a.commit();
      await dispatcher.pollAll();

      expect(handledIds(subscriber)).toEqual([aId, bId]);
      expect(await cursorOf('recorder')).toEqual(await positionOf(bId));
    } finally {
      await a.commit().catch(() => undefined);
      await closeTestDb(producer);
    }
  });

  it('starts a new subscriber before the events of a transaction still open', async () => {
    const before = await publishEra(1);
    const producer = await connectTestDb();
    const a = openTransactionWithEvent(producer, { eraId: 2 });
    try {
      const aId = await a.inserted;
      const subscriber = recorder('recorder');
      const dispatcher = await makeDispatcher([subscriber]);

      await dispatcher.pollAll();
      expect(await cursorOf('recorder')).toEqual(await positionOf(before));
      expect(subscriber.handle).not.toHaveBeenCalled();

      await a.commit();
      await dispatcher.pollAll();
      expect(handledIds(subscriber)).toEqual([aId]);
    } finally {
      await a.commit().catch(() => undefined);
      await closeTestDb(producer);
    }
  });

  it('skips a poison event for every subscriber and reports it once', async () => {
    const one = recorder('one');
    const two = recorder('two');
    const dispatcher = await makeDispatcher([one, two]);
    await dispatcher.pollAll();

    const poisonId = await publish('era_ended', POISON_PAYLOAD);
    const goodId = await publishEra(5);
    await dispatcher.pollAll();

    expect(handledIds(one)).toEqual([goodId]);
    expect(handledIds(two)).toEqual([goodId]);
    expect(await cursorOf('one')).toEqual(await positionOf(goodId));
    expect(await cursorOf('two')).toEqual(await positionOf(goodId));
    expect(reporter.report).toHaveBeenCalledTimes(1);
    expect(reporter.report).toHaveBeenCalledWith(
      expect.objectContaining<Partial<PoisonGameEvent>>({
        id: poisonId,
        type: 'era_ended',
        payload: POISON_PAYLOAD,
      }),
    );
  });
});
