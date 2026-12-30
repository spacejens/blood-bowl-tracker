import { NOMINATION_VOTE_ROUNDS } from '@blood-bowl-tracker/domain-enums';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';

import { expectUniqueConstraint } from '../../test-helpers/schema-assertions.test-helpers.js';
import {
  nominationVoteRoundEnum,
  nominationVotes,
  nominationVotesHistory,
} from './nomination-votes';

describe('nomination_votes', () => {
  const config = getTableConfig(nominationVotes);

  it('lives in the game_data schema under its own name', () => {
    expect(config.schema).toBe('game_data');
    expect(config.name).toBe('nomination_votes');
  });

  it.each(['competition_id', 'round', 'voter_discord_user_id', 'player_id'])(
    'requires %s, with no default',
    (name) => {
      const column = config.columns.find((c) => c.name === name);
      expect(column?.notNull).toBe(true);
      expect(column?.hasDefault).toBe(false);
    },
  );

  it('uses the shared domain-enums rounds', () => {
    expect(nominationVoteRoundEnum.enumValues).toEqual(NOMINATION_VOTE_ROUNDS);
  });

  it('allows one vote per competition, round and voter', () => {
    expectUniqueConstraint(nominationVotes, {
      name: 'nomination_votes_competition_round_voter_unique',
      columns: ['competition_id', 'round', 'voter_discord_user_id'],
    });
  });

  it('references the competition and the player', () => {
    const targets = config.foreignKeys.map(
      (fk) => getTableConfig(fk.reference().foreignTable).name,
    );
    expect(targets.toSorted()).toEqual(['competitions', 'players']);
  });

  it('tracks history', () => {
    expect(getTableConfig(nominationVotesHistory).name).toBe(
      'nomination_votes_history',
    );
  });
});
