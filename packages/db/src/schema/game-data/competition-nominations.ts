import { NOMINATION_STAGES } from '@blood-bowl-tracker/domain-enums';
import { sql } from 'drizzle-orm';
import { check, integer, serial, timestamp, unique } from 'drizzle-orm/pg-core';

import { historyTrackedTable } from '../history';
import { competitions } from './competitions';
import { gameData } from './pg-schema';

/**
 * See `NOMINATION_STAGES` in `@blood-bowl-tracker/domain-enums` for what each
 * value means.
 */
export const nominationStageEnum = gameData.enum(
  'nomination_stage',
  NOMINATION_STAGES,
);

/**
 * Where a competition stands in choosing the winner of its nominated trophy.
 * A competition without a row never opened for nominations.
 *
 * `grace_ends_at` is stored when the grace period starts, so changing the
 * configured length later does not move it. It is kept in later stages and is
 * null only while the competition is `open`.
 *
 * `open_announced_at` and `grace_announced_at` say when the bot claimed the
 * message announcing that stage, just before sending it. Null means it has not
 * been announced; a failed send makes it null again. One message can announce
 * both stages, and then sets both.
 *
 * `leaders_nominated_at` says when the bot dealt with nominating the
 * competition's statistical leaders, set in the transaction that stores those
 * nominations and also when there were none. Voting does not start before it is
 * set.
 */
const competitionNominationsTable = historyTrackedTable({
  schema: gameData,
  name: 'competition_nominations',
  columns: {
    id: serial('id').primaryKey(),
    competitionId: integer('competition_id')
      .references(() => competitions.id)
      .notNull(),
    stage: nominationStageEnum('stage').notNull(),
    graceEndsAt: timestamp('grace_ends_at', { withTimezone: true }),
    openAnnouncedAt: timestamp('open_announced_at', { withTimezone: true }),
    graceAnnouncedAt: timestamp('grace_announced_at', { withTimezone: true }),
    leadersNominatedAt: timestamp('leaders_nominated_at', {
      withTimezone: true,
    }),
  },
  extraConfig: (t) => ({
    uniqueCompetition: unique(
      'competition_nominations_competition_id_unique',
    ).on(t.competitionId),
    graceEndsAtAfterOpen: check(
      'competition_nominations_grace_ends_at_after_open',
      sql`(${t.stage} = 'open') = (${t.graceEndsAt} IS NULL)`,
    ),
  }),
});

export const competitionNominations = competitionNominationsTable.table;
export const competitionNominationsHistory =
  competitionNominationsTable.historyTable;

export type CompetitionNomination = typeof competitionNominations.$inferSelect;
export type NewCompetitionNomination =
  typeof competitionNominations.$inferInsert;
