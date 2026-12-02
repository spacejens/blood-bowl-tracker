import { getTableConfig } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';

import { competitionTeams } from './competition-teams';

describe('competition_teams', () => {
  it('is unique on (competition_id, team_era_id)', () => {
    const config = getTableConfig(competitionTeams);
    expect(config.uniqueConstraints).toHaveLength(1);
    const constraint = config.uniqueConstraints[0];
    expect(constraint.name).toBe(
      'competition_teams_competition_id_team_era_id_unique',
    );
    expect(constraint.columns.map((c) => c.name)).toEqual([
      'competition_id',
      'team_era_id',
    ]);
  });
});
