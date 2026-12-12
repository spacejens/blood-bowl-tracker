import { integer, serial, varchar } from 'drizzle-orm/pg-core';

import { xid8 } from '../xid8';
import { gameEventsSchema } from './pg-schema';

/** The longest game event subscriber name a cursor row can hold. */
export const GAME_EVENT_SUBSCRIBER_NAME_MAX_LENGTH = 64;

/**
 * How far each game event subscriber has got: the `(tx_id, id)` position of
 * the last event it was delivered (or skipped), in the outbox's delivery
 * order. A subscriber's row is created at the greatest position among events
 * whose transactions had all finished at that moment (or `(0, 0)` when there
 * are none), so a new subscriber never replays old events, yet still gets
 * the events of transactions that were open then, once they commit.
 *
 * Not history-tracked (see docs/database.md): it is operational state that
 * changes on every delivery. An event may be pruned once every cursor is at
 * or past its position.
 */
export const gameEventCursors = gameEventsSchema.table('game_event_cursors', {
  id: serial('id').primaryKey(),
  subscriber: varchar('subscriber', {
    length: GAME_EVENT_SUBSCRIBER_NAME_MAX_LENGTH,
  })
    .notNull()
    .unique(),
  lastTxId: xid8('last_tx_id').notNull(),
  lastEventId: integer('last_event_id').notNull(),
});

export type GameEventCursor = typeof gameEventCursors.$inferSelect;
