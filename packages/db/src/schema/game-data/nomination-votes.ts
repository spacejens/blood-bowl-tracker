import { NOMINATION_VOTE_ROUNDS } from '@blood-bowl-tracker/domain-enums';
import { integer, serial, unique, varchar } from 'drizzle-orm/pg-core';

import { historyTrackedTable } from '../history';
import { competitions } from './competitions';
import { gameData } from './pg-schema';
import { players } from './players';

/** See `NOMINATION_VOTE_ROUNDS` in `@blood-bowl-tracker/domain-enums`. */
export const nominationVoteRoundEnum = gameData.enum(
  'nomination_vote_round',
  NOMINATION_VOTE_ROUNDS,
);

/**
 * One coach's current choice in one round of voting. Changing a vote updates
 * the row. A vote for a player whose nominations have all been removed stays
 * stored, but readers count only votes for current candidates.
 */
const nominationVotesTable = historyTrackedTable({
  schema: gameData,
  name: 'nomination_votes',
  columns: {
    id: serial('id').primaryKey(),
    competitionId: integer('competition_id')
      .references(() => competitions.id)
      .notNull(),
    round: nominationVoteRoundEnum('round').notNull(),
    voterDiscordUserId: varchar('voter_discord_user_id', {
      length: 32,
    }).notNull(),
    playerId: integer('player_id')
      .references(() => players.id)
      .notNull(),
  },
  extraConfig: (t) => ({
    uniqueVoter: unique('nomination_votes_competition_round_voter_unique').on(
      t.competitionId,
      t.round,
      t.voterDiscordUserId,
    ),
  }),
});

export const nominationVotes = nominationVotesTable.table;
export const nominationVotesHistory = nominationVotesTable.historyTable;

export type NominationVote = typeof nominationVotes.$inferSelect;
export type NewNominationVote = typeof nominationVotes.$inferInsert;
