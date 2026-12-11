import { integer, serial, varchar } from 'drizzle-orm/pg-core';

import { historyTrackedTable } from '../history';
import { gameData } from './pg-schema';

/**
 * How far each game event subscriber has got: the id of the last event it
 * was delivered (or skipped). A subscriber's row is created at the then
 * current end of `game_events`, so a new subscriber never replays old
 * events. A cleanup of old events must keep every event above the lowest
 * `last_event_id`.
 */
const gameEventCursorsTable = historyTrackedTable({
  schema: gameData,
  name: 'game_event_cursors',
  columns: {
    id: serial('id').primaryKey(),
    subscriber: varchar('subscriber', { length: 64 }).notNull().unique(),
    lastEventId: integer('last_event_id').notNull(),
  },
});

export const gameEventCursors = gameEventCursorsTable.table;
export const gameEventCursorsHistory = gameEventCursorsTable.historyTable;

export type GameEventCursor = typeof gameEventCursors.$inferSelect;
