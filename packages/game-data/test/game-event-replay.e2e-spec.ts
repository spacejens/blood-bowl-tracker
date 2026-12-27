import type { Db } from '@blood-bowl-tracker/db';
import {
  DB,
  eq,
  gameEventCursors,
  gameEventGiveUps,
  gameEvents,
  LockNotAvailableClassifierService,
} from '@blood-bowl-tracker/db';
import {
  closeTestDb,
  resetGameDataTables,
} from '@blood-bowl-tracker/db/test-helpers';
import type {
  GameEventSubscriber,
  StoredGameEvent,
} from '@blood-bowl-tracker/game-events';
import {
  GAME_EVENT_GIVE_UP_LOCK_TIMEOUT_MS,
  GAME_EVENT_SUBSCRIBERS,
  GameEventGiveUpService,
  GameEventParserService,
  GameEventPrunerService,
  GameEventReaderService,
  GameEventReplayService,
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

const DAY_MS = 24 * 60 * 60 * 1000;
const SUBSCRIBER = 'settle';

type Handle = (event: StoredGameEvent) => Promise<void>;

function subscriber(handle: Mock<Handle>): GameEventSubscriber {
  return { name: SUBSCRIBER, eventTypes: ['era_ended'], handle };
}

describe('Game event replay (real Postgres)', () => {
  let db: Db;

  beforeAll(async () => {
    db = await connectTestDb();
  });

  afterAll(async () => {
    await closeTestDb(db);
  });

  beforeEach(async () => {
    await resetGameDataTables(db);
  });

  async function makeReplay(
    subscribers: GameEventSubscriber[],
    database: Db = db,
  ): Promise<GameEventReplayService> {
    const moduleRef = await Test.createTestingModule({
      providers: [
        GameEventReplayService,
        GameEventGiveUpService,
        LockNotAvailableClassifierService,
        GameEventParserService,
        ErrorLogService,
        { provide: DB, useValue: database },
        { provide: GAME_EVENT_SUBSCRIBERS, useValue: subscribers },
      ],
    }).compile();
    return moduleRef.get(GameEventReplayService);
  }

  async function makeGiveUps(database: Db): Promise<GameEventGiveUpService> {
    const moduleRef = await Test.createTestingModule({
      providers: [
        GameEventGiveUpService,
        LockNotAvailableClassifierService,
        { provide: DB, useValue: database },
      ],
    }).compile();
    return moduleRef.get(GameEventGiveUpService);
  }

  async function makePruner(): Promise<GameEventPrunerService> {
    const moduleRef = await Test.createTestingModule({
      providers: [
        GameEventPrunerService,
        GameEventReaderService,
        { provide: DB, useValue: db },
        {
          provide: GAME_EVENT_SUBSCRIBERS,
          useValue: [subscriber(vi.fn<Handle>())],
        },
      ],
    }).compile();
    return moduleRef.get(GameEventPrunerService);
  }

  async function publish(
    options: { payload?: unknown; daysAgo?: number } = {},
  ): Promise<number> {
    const row = await insertOne(
      db
        .insert(gameEvents)
        .values({
          type: 'era_ended',
          origin: 'tp-import',
          schemaVersion: 1,
          payload: options.payload ?? { eraId: 1 },
          occurredAt: new Date(Date.now() - (options.daysAgo ?? 0) * DAY_MS),
        })
        .returning({ id: gameEvents.id }),
    );
    return row.id;
  }

  async function giveUp(
    eventId: number,
    name: string = SUBSCRIBER,
  ): Promise<number> {
    const row = await insertOne(
      db
        .insert(gameEventGiveUps)
        .values({ subscriber: name, eventId, attempts: 5, lastError: 'boom' })
        .returning({ id: gameEventGiveUps.id }),
    );
    return row.id;
  }

  async function giveUpRow(id: number) {
    const rows = await db
      .select()
      .from(gameEventGiveUps)
      .where(eq(gameEventGiveUps.id, id));
    return defined(rows[0]);
  }

  it('replays the event to the subscriber and resolves the give-up as retried', async () => {
    const handle = vi.fn<Handle>().mockResolvedValue(undefined);
    const eventId = await publish();
    const id = await giveUp(eventId);

    const outcome = await (await makeReplay([subscriber(handle)])).replay(id);

    expect(outcome).toEqual({
      kind: 'replayed',
      subscriber: SUBSCRIBER,
      eventId,
    });
    expect(handle).toHaveBeenCalledTimes(1);
    expect(handle).toHaveBeenCalledWith(
      expect.objectContaining({
        id: eventId,
        type: 'era_ended',
        payload: { eraId: 1 },
      }),
    );
    const row = await giveUpRow(id);
    expect(row.resolution).toBe('retried');
    expect(row.resolvedAt).toBeInstanceOf(Date);
  });

  it('leaves the give-up open when the handler fails again', async () => {
    const handle = vi.fn<Handle>().mockRejectedValue(new Error('still broken'));
    const id = await giveUp(await publish());

    const outcome = await (await makeReplay([subscriber(handle)])).replay(id);

    expect(outcome).toMatchObject({
      kind: 'failed',
      errorMessage: 'still broken',
    });
    const row = await giveUpRow(id);
    expect(row.resolvedAt).toBeNull();
    expect(row.resolution).toBeNull();
    expect(row.lastError).toBe('boom');
    expect(await db.select().from(gameEventGiveUps)).toHaveLength(1);
  });

  it('reports a second replay of the same give-up as already resolved', async () => {
    const handle = vi.fn<Handle>().mockResolvedValue(undefined);
    const id = await giveUp(await publish());
    const replay = await makeReplay([subscriber(handle)]);

    await replay.replay(id);

    expect(await replay.replay(id)).toEqual({ kind: 'already-resolved' });
    expect(handle).toHaveBeenCalledTimes(1);
  });

  it('delivers concurrent replays of one give-up only once', async () => {
    const handle = vi.fn<Handle>(
      () => new Promise((resolve) => setTimeout(resolve, 200)),
    );
    const id = await giveUp(await publish());
    const replay = await makeReplay([subscriber(handle)]);

    const outcomes = await Promise.all([replay.replay(id), replay.replay(id)]);

    expect(outcomes.map((outcome) => outcome.kind).sort()).toEqual([
      'already-resolved',
      'replayed',
    ]);
    expect(handle).toHaveBeenCalledTimes(1);
  });

  it(
    'reports busy to a replay that cannot get the row lock in time, and the first replay still resolves',
    async () => {
      let finish: () => void = () => undefined;
      const handle = vi.fn<Handle>(
        () => new Promise<void>((resolve) => (finish = resolve)),
      );
      const id = await giveUp(await publish());
      // A client of its own for the second replay, so its wait for the row
      // lock cannot be confused with the first replay's connection use.
      const otherDb = await connectTestDb();
      try {
        const first = (await makeReplay([subscriber(handle)])).replay(id);
        await vi.waitFor(() => {
          expect(handle).toHaveBeenCalledTimes(1);
        });
        const second = await (
          await makeReplay([subscriber(handle)], otherDb)
        ).replay(id);
        finish();

        expect(second).toEqual({ kind: 'busy' });
        expect(await first).toMatchObject({ kind: 'replayed' });
      } finally {
        finish();
        await closeTestDb(otherDb);
      }
      expect(handle).toHaveBeenCalledTimes(1);
      expect((await giveUpRow(id)).resolution).toBe('retried');
    },
    GAME_EVENT_GIVE_UP_LOCK_TIMEOUT_MS + 10_000,
  );

  it(
    'bounds repeated Dismiss clicks on a give-up a running replay holds, which then resolves as retried',
    async () => {
      let finish: () => void = () => undefined;
      const handle = vi.fn<Handle>(
        () => new Promise<void>((resolve) => (finish = resolve)),
      );
      const id = await giveUp(await publish());
      // Each Dismiss click gets a client of its own, so every wait for the row
      // lock has a connection of its own and the waits overlap for certain,
      // whatever the pool does.
      const dismissDbs = await Promise.all(
        [1, 2, 3, 4].map(() => connectTestDb()),
      );
      try {
        const replay = (await makeReplay([subscriber(handle)])).replay(id);
        await vi.waitFor(() => {
          expect(handle).toHaveBeenCalledTimes(1);
        });
        const dismissers = await Promise.all(dismissDbs.map(makeGiveUps));
        const startedAt = Date.now();

        const dismissals = await Promise.all(
          dismissers.map((giveUps) => giveUps.resolveBounded(id, 'dismissed')),
        );
        const waitedMs = Date.now() - startedAt;

        expect(dismissals).toEqual([
          { kind: 'busy' },
          { kind: 'busy' },
          { kind: 'busy' },
          { kind: 'busy' },
        ]);
        // Every click waits out the timeout, and the waits overlap, so the
        // batch takes about one timeout; the upper bound is only generous
        // enough to survive a slow runner, well below four sequential waits.
        expect(waitedMs).toBeGreaterThanOrEqual(
          GAME_EVENT_GIVE_UP_LOCK_TIMEOUT_MS - 500,
        );
        expect(waitedMs).toBeLessThan(GAME_EVENT_GIVE_UP_LOCK_TIMEOUT_MS * 3);
        expect((await giveUpRow(id)).resolvedAt).toBeNull();

        finish();
        expect(await replay).toMatchObject({ kind: 'replayed' });
        expect((await giveUpRow(id)).resolution).toBe('retried');
        await expect(
          defined(dismissers[0]).resolveBounded(id, 'dismissed'),
        ).resolves.toEqual({ kind: 'not-open' });
      } finally {
        finish();
        await Promise.all(dismissDbs.map((client) => closeTestDb(client)));
      }
      expect(handle).toHaveBeenCalledTimes(1);
    },
    GAME_EVENT_GIVE_UP_LOCK_TIMEOUT_MS * 3 + 15_000,
  );

  it('reports a subscriber that is no longer registered and leaves the give-up open', async () => {
    const id = await giveUp(await publish(), 'removed');

    const outcome = await (
      await makeReplay([subscriber(vi.fn<Handle>())])
    ).replay(id);

    expect(outcome).toMatchObject({
      kind: 'unknown-subscriber',
      subscriber: 'removed',
    });
    expect((await giveUpRow(id)).resolvedAt).toBeNull();
  });

  it('reports an event that no longer parses and leaves the give-up open', async () => {
    const handle = vi.fn<Handle>();
    const id = await giveUp(await publish({ payload: { notAnEraId: true } }));

    const outcome = await (await makeReplay([subscriber(handle)])).replay(id);

    expect(outcome).toMatchObject({ kind: 'unparseable-event' });
    expect(handle).not.toHaveBeenCalled();
    expect((await giveUpRow(id)).resolvedAt).toBeNull();
  });

  it('lets pruning delete the event once its give-up is replayed', async () => {
    const eventId = await publish({ daysAgo: 31 });
    // Pruning always keeps the newest event, so a newer one is needed.
    const newestId = await publish();
    const position = defined(
      (
        await db
          .select({ txId: gameEvents.txId })
          .from(gameEvents)
          .where(eq(gameEvents.id, newestId))
      )[0],
    );
    await db.insert(gameEventCursors).values({
      subscriber: SUBSCRIBER,
      lastTxId: position.txId,
      lastEventId: newestId,
    });
    const id = await giveUp(eventId);
    const pruner = await makePruner();

    expect(await pruner.prune()).toBe(0);

    await (
      await makeReplay([
        subscriber(vi.fn<Handle>().mockResolvedValue(undefined)),
      ])
    ).replay(id);

    expect(await pruner.prune()).toBe(1);
    expect(
      (await db.select({ id: gameEvents.id }).from(gameEvents)).map(
        (row) => row.id,
      ),
    ).toEqual([newestId]);
    expect(await db.select().from(gameEventGiveUps)).toEqual([]);
  });
});
