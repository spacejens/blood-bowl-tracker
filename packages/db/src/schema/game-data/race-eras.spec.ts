import { getTableConfig } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';

import { raceEras } from './race-eras';

describe('race_eras', () => {
  it('is unique on (race_id, era_id)', () => {
    const config = getTableConfig(raceEras);
    expect(config.uniqueConstraints).toHaveLength(1);
    const constraint = config.uniqueConstraints[0];
    expect(constraint.name).toBe('race_eras_race_id_era_id_unique');
    expect(constraint.columns.map((c) => c.name)).toEqual([
      'race_id',
      'era_id',
    ]);
  });
});
