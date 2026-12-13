import { COMPETITION_TYPES } from '@blood-bowl-tracker/domain-enums';
import { date, integer, serial, varchar } from 'drizzle-orm/pg-core';

import { historyTrackedTable } from '../history';
import { competitionGroups } from './competition-groups';
import { eras } from './eras';
import { gameData } from './pg-schema';

/**
 * See `COMPETITION_TYPES` in `@blood-bowl-tracker/domain-enums` for what each
 * value means.
 */
export const competitionTypeEnum = gameData.enum(
  'competition_type',
  COMPETITION_TYPES,
);

const competitionsTable = historyTrackedTable({
  schema: gameData,
  name: 'competitions',
  columns: {
    id: serial('id').primaryKey(),
    name: varchar('name', { length: 255 }).notNull(),
    type: competitionTypeEnum('type').notNull(),
    eraId: integer('era_id')
      .references(() => eras.id)
      .notNull(),
    // Which recurring track this instance belongs to. NOT NULL with no
    // database default: an unclassified competition must fail loudly on
    // create rather than silently land in whichever group happens to be
    // id 1. Classification is curated per instance in
    // tools/import-manual/data/batches/001-initial-seed/competitions.json5,
    // which runs ahead of the BBL/TP importers so this column is already
    // correct by the time they run; a competition those importers reach
    // first, with no curated row, surfaces as a per-record import error
    // naming the missing field.
    competitionGroupId: integer('competition_group_id')
      .references(() => competitionGroups.id)
      .notNull(),
    // Null until the competition's first dated match is imported: a
    // competition TP announces before any match is played has no reliable
    // start date yet.
    startDate: date('start_date'),
    endDate: date('end_date'),
  },
});

export const competitions = competitionsTable.table;
export const competitionsHistory = competitionsTable.historyTable;

export type Competition = typeof competitions.$inferSelect;
export type NewCompetition = typeof competitions.$inferInsert;
