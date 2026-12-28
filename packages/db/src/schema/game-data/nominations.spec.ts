import { getTableConfig } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';

import { nominations, nominationsHistory } from './nominations';

describe('nominations', () => {
  const config = getTableConfig(nominations);
  const column = (name: string) => config.columns.find((c) => c.name === name);

  it('lives in the game_data schema under its own name', () => {
    expect(config.schema).toBe('game_data');
    expect(config.name).toBe('nominations');
  });

  it.each([
    'competition_id',
    'player_id',
    'reason',
    'nominator_discord_user_id',
    'by_bot',
  ])('requires %s, with no default', (name) => {
    expect(column(name)?.notNull).toBe(true);
    expect(column(name)?.hasDefault).toBe(false);
  });

  it.each(['match_id', 'channel_message_id', 'removed_at'])(
    'allows %s to be empty',
    (name) => {
      expect(column(name)?.notNull).toBe(false);
    },
  );

  it('stores removed_at as a timezone-aware timestamp', () => {
    expect(column('removed_at')?.getSQLType()).toBe('timestamp with time zone');
  });

  it('references the competition, the player and the match', () => {
    const targets = config.foreignKeys.map(
      (fk) => getTableConfig(fk.reference().foreignTable).name,
    );
    expect(targets.toSorted()).toEqual(['competitions', 'matches', 'players']);
  });

  it('lets a player be nominated any number of times', () => {
    expect(config.uniqueConstraints).toEqual([]);
  });

  it('tracks history', () => {
    expect(getTableConfig(nominationsHistory).name).toBe('nominations_history');
  });
});
