import { getTableConfig } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';

import {
  checkSql,
  expectUniqueConstraint,
} from '../../test-helpers/schema-assertions.test-helpers.js';
import { matches, matchesHistory, matchTeams } from './matches';

describe('match_teams', () => {
  it('is unique on (match_id, team_era_id)', () => {
    expectUniqueConstraint(matchTeams, {
      name: 'match_teams_match_id_team_era_id_unique',
      columns: ['match_id', 'team_era_id'],
    });
  });
});

describe('matches', () => {
  const column = (name: string) =>
    getTableConfig(matches).columns.find((c) => c.name === name);

  it('stores played_at as a timezone-aware timestamp', () => {
    expect(column('played_at')?.getSQLType()).toBe('timestamp with time zone');
  });

  it.each(['played_at', 'scheduled_at'])('leaves %s nullable', (name) => {
    expect(column(name)?.notNull).toBe(false);
  });

  it('stores scheduled_at as a timezone-aware timestamp', () => {
    expect(column('scheduled_at')?.getSQLType()).toBe(
      'timestamp with time zone',
    );
  });

  it.each(['played_at', 'scheduled_at'])(
    'leaves %s nullable in the history table too',
    (name) => {
      const historyColumn = getTableConfig(matchesHistory).columns.find(
        (c) => c.name === name,
      );
      expect(historyColumn?.notNull).toBe(false);
    },
  );

  it('never keeps a scheduled time on a played match', () => {
    expect(checkSql(matches, 'matches_scheduled_only_when_unplayed')).toBe(
      '"scheduled_at" IS NULL OR "played_at" IS NULL',
    );
  });
});
