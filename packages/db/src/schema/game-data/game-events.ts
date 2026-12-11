import {
  GAME_EVENT_ORIGINS,
  GAME_EVENT_TYPES,
} from '@blood-bowl-tracker/domain-enums';
import { integer, jsonb, serial, timestamp } from 'drizzle-orm/pg-core';

import { historyTrackedTable } from '../history';
import { gameData } from './pg-schema';

/** See `GAME_EVENT_TYPES` in `@blood-bowl-tracker/domain-enums`. */
export const gameEventTypeEnum = gameData.enum(
  'game_event_type',
  GAME_EVENT_TYPES,
);

/** See `GAME_EVENT_ORIGINS` in `@blood-bowl-tracker/domain-enums`. */
export const gameEventOriginEnum = gameData.enum(
  'game_event_origin',
  GAME_EVENT_ORIGINS,
);

/**
 * The game event outbox. A producer inserts its event in the same
 * transaction as the data write it describes, so an event exists exactly
 * when its write committed. `id` is the delivery order.
 *
 * `payload` is validated by the zod union in packages/game-events, on write
 * and again on read; its shape for a given `schema_version` is never edited
 * in place. `poison_reported_at` is set once a row that fails to parse has
 * been reported, so it is reported once however many subscribers meet it.
 */
const gameEventsTable = historyTrackedTable({
  schema: gameData,
  name: 'game_events',
  columns: {
    id: serial('id').primaryKey(),
    type: gameEventTypeEnum('type').notNull(),
    origin: gameEventOriginEnum('origin').notNull(),
    occurredAt: timestamp('occurred_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    schemaVersion: integer('schema_version').notNull(),
    payload: jsonb('payload').notNull(),
    poisonReportedAt: timestamp('poison_reported_at', { withTimezone: true }),
  },
});

export const gameEvents = gameEventsTable.table;
export const gameEventsHistory = gameEventsTable.historyTable;

export type GameEventRow = typeof gameEvents.$inferSelect;
export type NewGameEventRow = typeof gameEvents.$inferInsert;
