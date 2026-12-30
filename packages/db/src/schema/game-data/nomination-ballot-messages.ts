import { sql } from 'drizzle-orm';
import {
  integer,
  serial,
  timestamp,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/pg-core';

import { historyTrackedTable } from '../history';
import { competitions } from './competitions';
import { nominationVoteRoundEnum } from './nomination-votes';
import { gameData } from './pg-schema';

/**
 * The Discord messages that make up the ballot of one round of voting, in
 * `position` order from 0. In a forum channel the first is the post itself and
 * the others are messages inside it.
 *
 * `content_hash` is a SHA-256 of what the message was last sent with, so the
 * bot edits only messages that no longer match what is stored.
 *
 * `closed_at` is set once the message shows that voting is over; it is not
 * edited after that. `removed_at` is set when the message has been deleted.
 */
const nominationBallotMessagesTable = historyTrackedTable({
  schema: gameData,
  name: 'nomination_ballot_messages',
  columns: {
    id: serial('id').primaryKey(),
    competitionId: integer('competition_id')
      .references(() => competitions.id)
      .notNull(),
    round: nominationVoteRoundEnum('round').notNull(),
    position: integer('position').notNull(),
    discordMessageId: varchar('discord_message_id', { length: 32 }).notNull(),
    contentHash: varchar('content_hash', { length: 64 }).notNull(),
    closedAt: timestamp('closed_at', { withTimezone: true }),
    removedAt: timestamp('removed_at', { withTimezone: true }),
  },
  extraConfig: (t) => ({
    standingUnique: uniqueIndex('nomination_ballot_messages_standing_unique')
      .on(t.competitionId, t.round, t.position)
      .where(sql`${t.removedAt} IS NULL`),
  }),
});

export const nominationBallotMessages = nominationBallotMessagesTable.table;
export const nominationBallotMessagesHistory =
  nominationBallotMessagesTable.historyTable;

export type NominationBallotMessage =
  typeof nominationBallotMessages.$inferSelect;
export type NewNominationBallotMessage =
  typeof nominationBallotMessages.$inferInsert;
