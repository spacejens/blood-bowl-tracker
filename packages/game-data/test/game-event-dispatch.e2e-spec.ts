import type { Db } from '@blood-bowl-tracker/db';
import {
  DB,
  eq,
  gameEventCursors,
  gameEvents,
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
  GameEventParserService,
  GameEventReaderService,
  GameEventRetryStateService,
  GameEventSubscriberLockService,
  MAX_HANDLER_ATTEMPTS,
  POISON_GAME_EVENT_REPORTER,
  PoisonGameEventService,
} from '@blood-bowl-tracker/game-events';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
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

import { connectTestDb } from './e2e-database';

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
    const [row] = await db
      .insert(gameEvents)
      .values({ type, origin: 'tp-import', schemaVersion: 1, payload })
      .returning({ id: gameEvents.id });
    return row.id;
  }

  const publishEra = (eraId: number) => publish('era_ended', { eraId });

  async function cursorOf(name: string): Promise<number | undefined> {
    const [row] = await db
      .select()
      .from(gameEventCursors)
      .where(eq(gameEventCursors.subscriber, name));
    return row?.lastEventId;
  }

  const handledIds = (subscriber: Recorder) =>
    subscriber.handle.mock.calls.map(([event]) => event.id);

  it('starts a new subscriber at the end of the table, delivering nothing older', async () => {
    const before = await publishEra(1);
    const subscriber = recorder('recorder');
    const dispatcher = await makeDispatcher([subscriber]);

    await dispatcher.pollAll();

    expect(subscriber.handle).not.toHaveBeenCalled();
    expect(await cursorOf('recorder')).toBe(before);
  });

  it('delivers later events in id order and leaves the cursor on the last one', async () => {
    await publishEra(1);
    const subscriber = recorder('recorder');
    const dispatcher = await makeDispatcher([subscriber]);
    await dispatcher.pollAll();

    const ids = [await publishEra(2), await publishEra(3), await publishEra(4)];
    await dispatcher.pollAll();

    expect(handledIds(subscriber)).toEqual(ids);
    expect(await cursorOf('recorder')).toBe(ids[2]);
  });

  it('keeps an independent cursor per subscriber and filters by event type', async () => {
    const eras = recorder('eras');
    const kills = recorder('kills', { eventTypes: ['player_killed'] });
    const dispatcher = await makeDispatcher([eras, kills]);
    await dispatcher.pollAll();

    const eraId = await publishEra(2);
    await publish('player_killed', { playerId: 1, matchId: 1 });
    await dispatcher.pollAll();

    expect(handledIds(eras)).toEqual([eraId]);
    expect(eras.handle).toHaveBeenCalledTimes(1);
    expect(kills.handle).toHaveBeenCalledTimes(1);
    expect(handledIds(kills)).not.toContain(eraId);
    expect(await cursorOf('eras')).toBe(eraId);
    expect(await cursorOf('kills')).toBe(eraId + 1);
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
    expect(await cursorOf('recorder')).toBe(0);

    await dispatcher.pollAll();
    expect(handledIds(subscriber)).toEqual([id]);
  });

  it('delivers each event once when two dispatcher instances poll at the same time', async () => {
    const seen: number[] = [];
    const slow = () =>
      recorder('recorder', {
        handle: vi.fn<Handle>((event) => {
          seen.push(event.id);
          return new Promise<void>((resolve) => setTimeout(resolve, 30));
        }),
      });
    const first = await makeDispatcher([slow()]);
    const second = await makeDispatcher([slow()]);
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
    expect(await cursorOf('recorder')).toBe(ids[3]);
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
    expect(await cursorOf('failing')).toBe(stuck - 1);

    for (let poll = 0; poll < 40; poll++) {
      if ((await cursorOf('failing')) === stuck) {
        break;
      }
      await dispatcher.pollAll();
    }
    expect(failing.handle).toHaveBeenCalledTimes(MAX_HANDLER_ATTEMPTS);
    expect(await cursorOf('failing')).toBe(stuck);

    const next = await publishEra(3);
    await dispatcher.pollAll();
    expect(handledIds(failing).at(-1)).toBe(next);
    expect(await cursorOf('failing')).toBe(next);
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
    expect(await cursorOf('one')).toBe(goodId);
    expect(await cursorOf('two')).toBe(goodId);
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
