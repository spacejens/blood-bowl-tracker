import { describe, it } from 'vitest';

import { expectUniqueConstraint } from '../../test-helpers/schema-assertions.test-helpers.js';
import { positionsRaceEras } from './positions-race-eras';

describe('positions_race_eras', () => {
  it('is unique on (position_id, race_era_id)', () => {
    expectUniqueConstraint(positionsRaceEras, {
      name: 'positions_race_eras_position_id_race_era_id_unique',
      columns: ['position_id', 'race_era_id'],
    });
  });
});
