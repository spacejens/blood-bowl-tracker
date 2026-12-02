import { describe, it } from 'vitest';

import { expectUniqueConstraint } from '../../test-helpers/schema-assertions.test-helpers.js';
import { teamEras } from './team-eras';

describe('team_eras', () => {
  it('is unique on (team_id, era_id)', () => {
    expectUniqueConstraint(teamEras, {
      name: 'team_eras_team_id_era_id_unique',
      columns: ['team_id', 'era_id'],
    });
  });
});
