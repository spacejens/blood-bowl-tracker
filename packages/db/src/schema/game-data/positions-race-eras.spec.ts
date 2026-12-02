import { getTableConfig } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';

import { positionsRaceEras } from './positions-race-eras';

describe('positions_race_eras', () => {
  it('is unique on (position_id, race_era_id)', () => {
    const config = getTableConfig(positionsRaceEras);
    expect(config.uniqueConstraints).toHaveLength(1);
    const constraint = config.uniqueConstraints[0];
    expect(constraint.name).toBe(
      'positions_race_eras_position_id_race_era_id_unique',
    );
    expect(constraint.columns.map((c) => c.name)).toEqual([
      'position_id',
      'race_era_id',
    ]);
  });
});
