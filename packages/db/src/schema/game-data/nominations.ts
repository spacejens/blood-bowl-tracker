import { sql } from 'drizzle-orm';
import {
  boolean,
  integer,
  serial,
  text,
  timestamp,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/pg-core';

import { historyTrackedTable } from '../history';
import { competitions } from './competitions';
import { matches } from './matches';
import { gameData } from './pg-schema';
import { players } from './players';

/**
 * One nomination of a player for the trophy a competition takes nominations
 * for. People can nominate a player any number of times, by the same nominator
 * too. The bot does so only once per match, removed nominations included
 * (`nominations_bot_match_player_unique`), and once per competition for
 * leading its statistics, without a match
 * (`competition_nominations.leaders_nominated_at`).
 *
 * `match_id` is null when the nomination is not about one match.
 *
 * `by_bot`, not the nominator's id, says whether the bot made the nomination:
 * a database restored under another bot application holds the ids of the
 * earlier one.
 *
 * `channel_message_id` is the nomination's post in the nominations channel,
 * null when it was never posted. The channel comes from bot configuration and
 * is not stored. The id is kept when the nomination is removed.
 *
 * `removed_at` is null while the nomination stands. Tracked rows cannot be
 * deleted, so readers leave out rows that have it set.
 */
const nominationsTable = historyTrackedTable({
  schema: gameData,
  name: 'nominations',
  columns: {
    id: serial('id').primaryKey(),
    competitionId: integer('competition_id')
      .references(() => competitions.id)
      .notNull(),
    playerId: integer('player_id')
      .references(() => players.id)
      .notNull(),
    matchId: integer('match_id').references(() => matches.id),
    reason: text('reason').notNull(),
    nominatorDiscordUserId: varchar('nominator_discord_user_id', {
      length: 32,
    }).notNull(),
    byBot: boolean('by_bot').notNull(),
    channelMessageId: varchar('channel_message_id', { length: 32 }),
    removedAt: timestamp('removed_at', { withTimezone: true }),
  },
  extraConfig: (t) => ({
    botMatchPlayerUnique: uniqueIndex('nominations_bot_match_player_unique')
      .on(t.matchId, t.playerId)
      .where(sql`${t.byBot}`),
  }),
});

export const nominations = nominationsTable.table;
export const nominationsHistory = nominationsTable.historyTable;

export type Nomination = typeof nominations.$inferSelect;
export type NewNomination = typeof nominations.$inferInsert;
