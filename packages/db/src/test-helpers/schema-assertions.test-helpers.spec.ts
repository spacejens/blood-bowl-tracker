import { describe, expect, it } from 'vitest';

import { competitionTeams } from '../schema/game-data/competition-teams.js';
import { matchEvents } from '../schema/game-data/match-events.js';
import {
  checkSql,
  expectUniqueConstraint,
  renderSql,
} from './schema-assertions.test-helpers.js';

describe('schema-assertions test helpers', () => {
  it('checkSql renders a check without the table qualifier', () => {
    expect(checkSql(matchEvents, 'match_events_action_or_consequence')).toMatch(
      /^\("event_type" IS NOT NULL AND/v,
    );
  });

  it('checkSql fails for an unknown check name', () => {
    expect(() => checkSql(matchEvents, 'nope')).toThrow();
  });

  it('renderSql fails for an undefined condition', () => {
    expect(() => renderSql(matchEvents, undefined)).toThrow();
  });

  it('expectUniqueConstraint passes on the matching constraint', () => {
    expectUniqueConstraint(competitionTeams, {
      name: 'competition_teams_competition_id_team_era_id_unique',
      columns: ['competition_id', 'team_era_id'],
    });
  });

  it('expectUniqueConstraint fails on a wrong name or columns', () => {
    expect(() => {
      expectUniqueConstraint(competitionTeams, {
        name: 'other',
        columns: ['competition_id', 'team_era_id'],
      });
    }).toThrow();
    expect(() => {
      expectUniqueConstraint(competitionTeams, {
        name: 'competition_teams_competition_id_team_era_id_unique',
        columns: ['team_era_id', 'competition_id'],
      });
    }).toThrow();
  });
});
