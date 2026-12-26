import type { Db } from '@blood-bowl-tracker/db';
import {
  asc,
  DB,
  eq,
  gameEventCursors,
  gameEventGiveUps,
  gameEvents,
  sql,
} from '@blood-bowl-tracker/db';
import {
  closeTestDb,
  resetGameDataTables,
} from '@blood-bowl-tracker/db/test-helpers';
import type { GameEventSubscriber } from '@blood-bowl-tracker/game-events';
import {
  GAME_EVENT_SUBSCRIBERS,
  GameEventPrunerService,
  GameEventReaderService,
  PRUNE_BATCH_SIZE,
} from '@blood-bowl-tracker/game-events';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { connectTestDb, insertOne } from './e2e-database';

const DAY_MS = 24 * 60 * 60 * 1000;

const subscriber = (name: string): GameEventSubscriber => ({
  name,
  eventTypes: ['era_ended'],
  handle: () => Promise.resolve(),
});

describe('Game event pruning (real Postgres)', () => {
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

  async function makePruner(names: string[]): Promise<GameEventPrunerService> {
    const moduleRef = await Test.createTestingModule({
      providers: [
        GameEventPrunerService,
        GameEventReaderService,
        { provide: DB, useValue: db },
        { provide: GAME_EVENT_SUBSCRIBERS, useValue: names.map(subscriber) },
      ],
    }).compile();
    return moduleRef.get(GameEventPrunerService);
  }

  /** Publishes one event, in its own transaction, `daysAgo` days old. */
  async function publish(
    options: { daysAgo?: number; poison?: boolean } = {},
  ): Promise<number> {
    const row = await insertOne(
      db
        .insert(gameEvents)
        .values({
          type: 'era_ended',
          origin: 'tp-import',
          schemaVersion: 1,
          payload: { eraId: 1 },
          occurredAt: new Date(Date.now() - (options.daysAgo ?? 31) * DAY_MS),
          poisonReportedAt: options.poison === true ? new Date() : null,
        })
        .returning({ id: gameEvents.id }),
    );
    return row.id;
  }

  async function publishMany(count: number): Promise<number[]> {
    const ids: number[] = [];
    for (let i = 0; i < count; i++) {
      ids.push(await publish());
    }
    return ids;
  }

  /** Puts `name`'s cursor on the event `eventId`. */
  async function setCursor(name: string, eventId: number): Promise<void> {
    const position = defined(
      (
        await db
          .select({ txId: gameEvents.txId, eventId: gameEvents.id })
          .from(gameEvents)
          .where(eq(gameEvents.id, eventId))
      )[0],
    );
    await db.insert(gameEventCursors).values({
      subscriber: name,
      lastTxId: position.txId,
      lastEventId: position.eventId,
    });
  }

  async function giveUp(eventId: number, resolved: boolean): Promise<void> {
    await db.insert(gameEventGiveUps).values({
      subscriber: 'a',
      eventId,
      attempts: 5,
      lastError: 'boom',
      resolvedAt: resolved ? new Date() : null,
      resolution: resolved ? 'dismissed' : null,
    });
  }

  async function remainingIds(): Promise<number[]> {
    const rows = await db
      .select({ id: gameEvents.id })
      .from(gameEvents)
      .orderBy(asc(gameEvents.id));
    return rows.map((row) => row.id);
  }

  it('deletes up to the lowest registered cursor, inclusive', async () => {
    const [, e2, e3, e4, e5] = await publishMany(5);
    await setCursor('a', defined(e4));
    await setCursor('b', defined(e2));

    expect(await (await makePruner(['a', 'b'])).prune()).toBe(2);

    expect(await remainingIds()).toEqual([e3, e4, e5]);
  });

  it('ignores the cursor row of a subscriber no longer registered', async () => {
    const [e1, , e3, e4] = await publishMany(4);
    await setCursor('removed', defined(e1));
    await setCursor('a', defined(e3));

    expect(await (await makePruner(['a'])).prune()).toBe(3);

    expect(await remainingIds()).toEqual([e4]);
  });

  it('deletes nothing while a registered subscriber has no cursor', async () => {
    const [, e2] = await publishMany(3);
    await setCursor('a', defined(e2));

    expect(await (await makePruner(['a', 'b'])).prune()).toBe(0);

    expect(await remainingIds()).toHaveLength(3);
  });

  it('keeps events younger than the retention period', async () => {
    await publish({ daysAgo: 31 });
    const recent = await publish({ daysAgo: 29 });
    const newest = await publish();
    await setCursor('a', newest);

    expect(await (await makePruner(['a'])).prune()).toBe(1);

    expect(await remainingIds()).toEqual([recent, newest]);
  });

  it('keeps an event with an unresolved give-up', async () => {
    const [e1, , e3, e4] = await publishMany(4);
    await giveUp(defined(e1), false);
    await setCursor('a', defined(e3));

    expect(await (await makePruner(['a'])).prune()).toBe(2);

    expect(await remainingIds()).toEqual([e1, e4]);
  });

  it('deletes a resolved give-up together with its event', async () => {
    const [e1, e2] = await publishMany(2);
    await giveUp(defined(e1), true);
    await setCursor('a', defined(e2));

    expect(await (await makePruner(['a'])).prune()).toBe(1);

    expect(await remainingIds()).toEqual([e2]);
    expect(await db.select().from(gameEventGiveUps)).toEqual([]);
  });

  it('keeps poison events', async () => {
    const poison = await publish({ poison: true });
    const [, e3] = await publishMany(2);
    await setCursor('a', defined(e3));

    expect(await (await makePruner(['a'])).prune()).toBe(1);

    expect(await remainingIds()).toEqual([poison, e3]);
  });

  it('keeps the newest event below the horizon', async () => {
    const [, e2] = await publishMany(2);
    await setCursor('a', defined(e2));

    expect(await (await makePruner(['a'])).prune()).toBe(1);

    expect(await remainingIds()).toEqual([e2]);
  });

  it('keeps events of transactions at or above the horizon', async () => {
    const [, z2] = await publishMany(2);
    const producer = await connectTestDb();
    let releaseProducer: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      releaseProducer = resolve;
    });
    let txIdTaken: () => void = () => undefined;
    const taken = new Promise<void>((resolve) => {
      txIdTaken = resolve;
    });
    const open = producer.transaction(async (tx) => {
      await tx.execute(sql`select pg_current_xact_id()`);
      txIdTaken();
      await held;
    });
    try {
      await Promise.race([taken, open]);
      const [a, b] = await publishMany(2);
      await setCursor('a', defined(b));

      expect(await (await makePruner(['a'])).prune()).toBe(1);
      expect(await remainingIds()).toEqual([z2, a, b]);

      releaseProducer();
      await open;
      expect(await (await makePruner(['a'])).prune()).toBe(2);
      expect(await remainingIds()).toEqual([b]);
    } finally {
      releaseProducer();
      await open.catch(() => undefined);
      await closeTestDb(producer);
    }
  });

  it('deletes across several batches', async () => {
    const total = PRUNE_BATCH_SIZE * 2 + 2;
    const rows = await db
      .insert(gameEvents)
      .values(
        Array.from({ length: total }, () => ({
          type: 'era_ended' as const,
          origin: 'tp-import' as const,
          schemaVersion: 1,
          payload: { eraId: 1 },
          occurredAt: new Date(Date.now() - 31 * DAY_MS),
        })),
      )
      .returning({ id: gameEvents.id });
    const newest = Math.max(...rows.map((row) => row.id));
    await setCursor('a', newest);

    expect(await (await makePruner(['a'])).prune()).toBe(total - 1);

    expect(await remainingIds()).toEqual([newest]);
  });
});
