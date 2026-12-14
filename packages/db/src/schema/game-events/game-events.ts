import {
  GAME_EVENT_ORIGINS,
  GAME_EVENT_TYPES,
} from '@blood-bowl-tracker/domain-enums';
import { sql } from 'drizzle-orm';
import { index, integer, jsonb, serial, timestamp } from 'drizzle-orm/pg-core';

import { xid8 } from '../xid8';
import { gameEventsSchema } from './pg-schema';

/** See `GAME_EVENT_TYPES` in `@blood-bowl-tracker/domain-enums`. */
export const gameEventTypeEnum = gameEventsSchema.enum(
  'game_event_type',
  GAME_EVENT_TYPES,
);

/** See `GAME_EVENT_ORIGINS` in `@blood-bowl-tracker/domain-enums`. */
export const gameEventOriginEnum = gameEventsSchema.enum(
  'game_event_origin',
  GAME_EVENT_ORIGINS,
);

/**
 * The game event outbox. A producer inserts its event in the same
 * transaction as the data write it describes, so an event exists exactly
 * when its write committed.
 *
 * `tx_id` is the id of the inserting transaction. Delivery order is
 * `(tx_id, id)`, and a row is delivered only once `tx_id` is below the
 * oldest transaction still running, so every event of an older transaction
 * is final before any is delivered. `id` alone is not a safe order: serial
 * ids are drawn at insert, not at commit. `occurred_at` is the inserting
 * transaction's start time. The database assigns `tx_id`; no caller sets it.
 *
 * `payload` is validated by the zod union in packages/game-events, on write
 * and again on read; its shape for a given `schema_version` is never edited
 * in place. `poison_reported_at` is set once a row that fails to parse has
 * been reported, so it is reported once however many subscribers meet it;
 * it is the only column ever updated.
 *
 * Not history-tracked (see docs/database.md): rows never change beyond the
 * poison mark. An event may be deleted once every subscriber's cursor is at
 * or past its `(tx_id, id)` position and it has no give-up row (see
 * `game_event_give_ups`); `GameEventPrunerService` in packages/game-events
 * deletes such events once they are old enough.
 */
export const gameEvents = gameEventsSchema.table(
  'game_events',
  {
    id: serial('id').primaryKey(),
    type: gameEventTypeEnum('type').notNull(),
    origin: gameEventOriginEnum('origin').notNull(),
    occurredAt: timestamp('occurred_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    schemaVersion: integer('schema_version').notNull(),
    payload: jsonb('payload').notNull(),
    poisonReportedAt: timestamp('poison_reported_at', { withTimezone: true }),
    txId: xid8('tx_id')
      .notNull()
      .default(sql`pg_current_xact_id()`),
  },
  (t) => [index('game_events_tx_id_id_index').on(t.txId, t.id)],
);

export type GameEventRow = typeof gameEvents.$inferSelect;
/**
 * An event row as a producer inserts it. `txId` is left out on purpose: the
 * database assigns it, and a caller choosing it would break the horizon
 * invariant.
 */
export type NewGameEventRow = Omit<typeof gameEvents.$inferInsert, 'txId'>;
