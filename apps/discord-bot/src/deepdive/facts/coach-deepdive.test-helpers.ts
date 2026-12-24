import { CoachesQueriesService } from '@blood-bowl-tracker/game-data-queries';
import { Test } from '@nestjs/testing';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { DatabaseTimeoutService } from '../../database-timeout.service';
import { mockDatabaseTimeout } from '../../database-timeout-mock.test-helpers';
import { EntityComponentsService } from '../../entity-components.service';
import {
  nullEntityComponents,
  type ObservableEntityComponents,
} from '../../entity-components-mock.test-helpers';
import { LeaderboardService } from '../../insights/leaderboard.service';
import { TeamContextService } from '../../insights/team-context.service';
import { passthroughTeamContext } from '../../insights/team-context-mock.test-helpers';
import { DateRangeFormatterService } from '../../shared/date-range-formatter.service';
import { NumberFormatterService } from '../../shared/number-formatter.service';
import { CoachDeepdiveService } from './coach-deepdive.service';
import type { CoachDeepdiveSection } from './coach-deepdive-section';
import { CoachRecentTeamsSectionService } from './coach-recent-teams-section.service';
import { CoachTrophiesSectionService } from './coach-trophies-section.service';

/**
 * Test-only helper. Do not import from production code.
 *
 * Shared builders for `CoachDeepdiveService` specs, split across
 * `coach-deepdive.service.spec.ts` (header, career span, top-teams list)
 * and `coach-deepdive.service.sections.spec.ts` (trophy and recent-teams
 * composition) to keep each file under the repo's 1000-line spec ceiling.
 */

export const EMPTY_SECTION: CoachDeepdiveSection = { lines: [], entries: [] };

/** A trophies section mock whose `build` resolves to the given result. */
export function trophiesSectionMock(
  result: CoachDeepdiveSection | string = EMPTY_SECTION,
): MockProxy<CoachTrophiesSectionService> {
  const section = mock<CoachTrophiesSectionService>();
  section.build.mockResolvedValue(result);
  return section;
}

/** A recent-teams section mock whose `build` resolves to the given result. */
export function recentTeamsSectionMock(
  result: CoachDeepdiveSection | string = EMPTY_SECTION,
): MockProxy<CoachRecentTeamsSectionService> {
  const section = mock<CoachRecentTeamsSectionService>();
  section.build.mockResolvedValue(result);
  return section;
}

export interface MakeServiceOptions {
  coaches: CoachesQueriesService;
  databaseTimeout?: MockProxy<DatabaseTimeoutService>;
  leaderboard?: MockProxy<LeaderboardService>;
  entityComponents?: ObservableEntityComponents;
  teamContext?: MockProxy<TeamContextService>;
  trophiesSection?: MockProxy<CoachTrophiesSectionService>;
  recentTeamsSection?: MockProxy<CoachRecentTeamsSectionService>;
}

export async function makeService({
  coaches,
  databaseTimeout = mockDatabaseTimeout(),
  leaderboard = mock<LeaderboardService>(),
  entityComponents = nullEntityComponents(),
  teamContext = passthroughTeamContext(),
  trophiesSection = trophiesSectionMock(),
  recentTeamsSection = recentTeamsSectionMock(),
}: MakeServiceOptions): Promise<{
  service: CoachDeepdiveService;
  leaderboard: MockProxy<LeaderboardService>;
  entityComponents: ObservableEntityComponents;
  teamContext: MockProxy<TeamContextService>;
  trophiesSection: MockProxy<CoachTrophiesSectionService>;
  recentTeamsSection: MockProxy<CoachRecentTeamsSectionService>;
}> {
  const moduleRef = await Test.createTestingModule({
    providers: [
      CoachDeepdiveService,
      NumberFormatterService,
      DateRangeFormatterService,
      { provide: CoachesQueriesService, useValue: coaches },
      { provide: DatabaseTimeoutService, useValue: databaseTimeout },
      { provide: LeaderboardService, useValue: leaderboard },
      { provide: EntityComponentsService, useValue: entityComponents },
      { provide: TeamContextService, useValue: teamContext },
      { provide: CoachTrophiesSectionService, useValue: trophiesSection },
      {
        provide: CoachRecentTeamsSectionService,
        useValue: recentTeamsSection,
      },
    ],
  }).compile();
  return {
    service: moduleRef.get(CoachDeepdiveService),
    leaderboard,
    entityComponents,
    teamContext,
    trophiesSection,
    recentTeamsSection,
  };
}

export function makeCoaches(options: {
  coach?: { id: number; name: string };
  eras?: { id: number; name: string }[];
  span?: { start: string; end: string };
  topTeams?: { id: number; name: string; count: number }[];
}): CoachesQueriesService {
  const coaches = mock<CoachesQueriesService>();
  coaches.findById.mockResolvedValue(options.coach);
  coaches.listEras.mockResolvedValue(options.eras ?? []);
  coaches.getCareerSpan.mockResolvedValue(options.span);
  coaches.getTopTeamsByMatchesPlayed.mockResolvedValue(options.topTeams ?? []);
  return coaches;
}
