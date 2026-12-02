import { getTableConfig } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';

import { matches, matchTeams } from './matches';

describe('match_teams', () => {
  it('is unique on (match_id, team_era_id)', () => {
    const config = getTableConfig(matchTeams);
    expect(config.uniqueConstraints).toHaveLength(1);
    const constraint = config.uniqueConstraints[0];
    expect(constraint.name).toBe('match_teams_match_id_team_era_id_unique');
    expect(constraint.columns.map((c) => c.name)).toEqual([
      'match_id',
      'team_era_id',
    ]);
  });
});

describe('matches', () => {
  it('stores played_at as a timezone-aware timestamp', () => {
    const column = getTableConfig(matches).columns.find(
      (c) => c.name === 'played_at',
    );
    expect(column?.getSQLType()).toBe('timestamp with time zone');
  });
});
