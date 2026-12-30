import { defined } from '@blood-bowl-tracker/test-support';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';

import { renderSql } from '../../test-helpers/schema-assertions.test-helpers.js';
import {
  nominationBallotMessages,
  nominationBallotMessagesHistory,
} from './nomination-ballot-messages';

describe('nomination_ballot_messages', () => {
  const config = getTableConfig(nominationBallotMessages);
  const column = (name: string) => config.columns.find((c) => c.name === name);

  it('lives in the game_data schema under its own name', () => {
    expect(config.schema).toBe('game_data');
    expect(config.name).toBe('nomination_ballot_messages');
  });

  it.each([
    'competition_id',
    'round',
    'position',
    'discord_message_id',
    'content_hash',
  ])('requires %s, with no default', (name) => {
    expect(column(name)?.notNull).toBe(true);
    expect(column(name)?.hasDefault).toBe(false);
  });

  it.each(['closed_at', 'removed_at'])(
    'stores %s as a nullable timezone-aware timestamp',
    (name) => {
      expect(column(name)?.notNull).toBe(false);
      expect(column(name)?.getSQLType()).toBe('timestamp with time zone');
    },
  );

  it('has one standing message per part of a ballot', () => {
    const { config: index } = defined(config.indexes[0]);
    expect(index.name).toBe('nomination_ballot_messages_standing_unique');
    expect(index.unique).toBe(true);
    expect(renderSql(nominationBallotMessages, index.where)).toBe(
      '"removed_at" IS NULL',
    );
  });

  it('tracks history', () => {
    expect(getTableConfig(nominationBallotMessagesHistory).name).toBe(
      'nomination_ballot_messages_history',
    );
  });
});
