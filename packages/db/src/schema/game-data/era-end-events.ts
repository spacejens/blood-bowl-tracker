import { integer, serial } from 'drizzle-orm/pg-core';

import { historyTrackedTable } from '../history';
import { eras } from './eras';
import { gameData } from './pg-schema';

/**
 * The eras an `era_ended` game event has been published for, so the daily
 * clock publishes each era's end exactly once. The row and the event are
 * written in one transaction.
 */
const eraEndEventsTable = historyTrackedTable({
  schema: gameData,
  name: 'era_end_events',
  columns: {
    id: serial('id').primaryKey(),
    eraId: integer('era_id')
      .references(() => eras.id)
      .notNull()
      .unique(),
  },
});

export const eraEndEvents = eraEndEventsTable.table;
export const eraEndEventsHistory = eraEndEventsTable.historyTable;

export type EraEndEvent = typeof eraEndEvents.$inferSelect;
