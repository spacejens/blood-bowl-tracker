import { CoachesQueriesService } from '@blood-bowl-tracker/game-data-queries';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { DatabaseTimeoutService } from '../../database-timeout.service';
import {
  mockDatabaseTimeout,
  stubDatabaseTimeoutOnce,
} from '../../database-timeout-mock.test-helpers';
import {
  DEEPDIVE_COACH_RECENT_TEAM_CONTEXT_TIMEOUT_MESSAGE,
  DEEPDIVE_COACH_RECENT_TEAMS_TIMEOUT_MESSAGE,
} from '../../error-messages';
import { TeamContextService } from '../../insights/team-context.service';
import { passthroughTeamContext } from '../../insights/team-context-mock.test-helpers';
import { TEAM_BUTTON_CUSTOM_ID_PREFIX } from '../button-custom-ids';
import { CoachRecentTeamsSectionService } from './coach-recent-teams-section.service';

const recentTeams = [
  { id: 22, name: 'Gouged Eye', lastPlayed: '2024-05-01' },
  { id: 11, name: 'Reikland Reavers', lastPlayed: '2023-06-10' },
];

describe('CoachRecentTeamsSectionService', () => {
  let service: CoachRecentTeamsSectionService;
  let coaches: MockProxy<CoachesQueriesService>;
  let databaseTimeout: MockProxy<DatabaseTimeoutService>;
  let teamContext: MockProxy<TeamContextService>;

  beforeEach(async () => {
    coaches = mock<CoachesQueriesService>();
    databaseTimeout = mockDatabaseTimeout();
    teamContext = passthroughTeamContext(' (Human)');
    const moduleRef = await Test.createTestingModule({
      providers: [
        CoachRecentTeamsSectionService,
        { provide: CoachesQueriesService, useValue: coaches },
        { provide: DatabaseTimeoutService, useValue: databaseTimeout },
        { provide: TeamContextService, useValue: teamContext },
      ],
    }).compile();
    service = moduleRef.get(CoachRecentTeamsSectionService);
  });

  it('renders a heading and one row per team with its race and last match day', async () => {
    coaches.getRecentTeams.mockResolvedValue(recentTeams);

    const section = await service.build(7);

    expect(section).toEqual({
      lines: [
        'Recent teams:',
        'Gouged Eye (Human) — 2024-05-01',
        'Reikland Reavers (Human) — 2023-06-10',
      ],
      entries: [
        {
          customIdPrefix: TEAM_BUTTON_CUSTOM_ID_PREFIX,
          entityId: '22',
          label: 'Gouged Eye',
        },
        {
          customIdPrefix: TEAM_BUTTON_CUSTOM_ID_PREFIX,
          entityId: '11',
          label: 'Reikland Reavers',
        },
      ],
    });
  });

  it('asks for the five most recent teams of the requested coach', async () => {
    coaches.getRecentTeams.mockResolvedValue([]);

    await service.build(7);

    expect(coaches.getRecentTeams).toHaveBeenCalledWith(7, 5);
  });

  it('looks up only the race, keyed by team id', async () => {
    coaches.getRecentTeams.mockResolvedValue(recentTeams);

    await service.build(7);

    const [rows, teamIdOf, options] = defined(
      teamContext.attachSuffixes.mock.calls[0],
    );
    expect(rows).toEqual(recentTeams);
    expect(teamIdOf(recentTeams[0])).toBe(22);
    expect(options).toEqual({ includeRace: true, includeCoach: false });
  });

  it('returns an empty section without a race lookup when the coach has no played teams', async () => {
    coaches.getRecentTeams.mockResolvedValue([]);

    await expect(service.build(7)).resolves.toEqual({ lines: [], entries: [] });
    expect(teamContext.attachSuffixes).not.toHaveBeenCalled();
  });

  it('returns the recent-teams timeout message when the query times out', async () => {
    coaches.getRecentTeams.mockResolvedValue(recentTeams);
    stubDatabaseTimeoutOnce(databaseTimeout);

    await expect(service.build(7)).resolves.toBe(
      DEEPDIVE_COACH_RECENT_TEAMS_TIMEOUT_MESSAGE,
    );
  });

  it('returns the team-context timeout message when the race lookup times out', async () => {
    coaches.getRecentTeams.mockResolvedValue(recentTeams);
    // run() call order: query, suffixes. The passthrough lets the query
    // through; the stubbed call is the suffix lookup.
    databaseTimeout.run.mockImplementationOnce(async (work) => work);
    stubDatabaseTimeoutOnce(databaseTimeout);

    await expect(service.build(7)).resolves.toBe(
      DEEPDIVE_COACH_RECENT_TEAM_CONTEXT_TIMEOUT_MESSAGE,
    );
  });
});
