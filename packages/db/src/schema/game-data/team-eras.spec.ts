import { getTableConfig } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';

import { teamEras } from './team-eras';

describe('team_eras', () => {
  it('is unique on (team_id, era_id)', () => {
    const config = getTableConfig(teamEras);
    expect(config.uniqueConstraints).toHaveLength(1);
    const constraint = config.uniqueConstraints[0];
    expect(constraint.name).toBe('team_eras_team_id_era_id_unique');
    expect(constraint.columns.map((c) => c.name)).toEqual([
      'team_id',
      'era_id',
    ]);
  });
});
