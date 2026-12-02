import { describe, it } from 'vitest';

import { expectUniqueConstraint } from '../../test-helpers/schema-assertions.test-helpers.js';
import { competitionTeams } from './competition-teams';

describe('competition_teams', () => {
  it('is unique on (competition_id, team_era_id)', () => {
    expectUniqueConstraint(competitionTeams, {
      name: 'competition_teams_competition_id_team_era_id_unique',
      columns: ['competition_id', 'team_era_id'],
    });
  });
});
