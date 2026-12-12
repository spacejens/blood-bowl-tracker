import { boolean, date, integer, serial, varchar } from 'drizzle-orm/pg-core';

import { historyTrackedTable } from '../history';
import { leagues } from './leagues';
import { gameData } from './pg-schema';

const erasTable = historyTrackedTable({
  schema: gameData,
  name: 'eras',
  columns: {
    id: serial('id').primaryKey(),
    name: varchar('name', { length: 255 }).notNull(),
    leagueId: integer('league_id')
      .references(() => leagues.id)
      .notNull(),
    startDate: date('start_date').notNull(),
    endDate: date('end_date'),
    /**
     * Whether the `era_ended` game event has been published for this era.
     * Set once, in the same transaction as the event, by `EraEndEventsService`
     * in packages/game-data; no importer or API input writes it.
     */
    endEventPublished: boolean('end_event_published').notNull().default(false),
  },
});

export const eras = erasTable.table;
export const erasHistory = erasTable.historyTable;

export type Era = typeof eras.$inferSelect;
export type NewEra = typeof eras.$inferInsert;
