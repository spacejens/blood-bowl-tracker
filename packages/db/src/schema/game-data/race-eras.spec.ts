import { describe, it } from 'vitest';

import { expectUniqueConstraint } from '../../test-helpers/schema-assertions.test-helpers.js';
import { raceEras } from './race-eras';

describe('race_eras', () => {
  it('is unique on (race_id, era_id)', () => {
    expectUniqueConstraint(raceEras, {
      name: 'race_eras_race_id_era_id_unique',
      columns: ['race_id', 'era_id'],
    });
  });
});
