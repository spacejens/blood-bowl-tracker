import type { FactScope } from '@blood-bowl-tracker/game-data';
import type { TeamAverageDirection } from '@blood-bowl-tracker/game-data-queries';
import {
  TeamAverageStatisticsService,
  TeamsStatisticsService,
} from '@blood-bowl-tracker/game-data-queries';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { TEAM_BUTTON_CUSTOM_ID_PREFIX } from '../../deepdive/button-custom-ids';
import {
  TEAM_AVERAGE_TOPLIST_NO_DATA_MESSAGE,
  TEAM_AVERAGE_TOPLIST_TIMEOUT_MESSAGE,
} from '../../error-messages';
import { NumberFormatterService } from '../../shared/number-formatter.service';
import type { ResolveToplistOptions } from '../leaderboard.service';
import {
  LeaderboardService,
  TOPLIST_FETCH_LIMIT,
} from '../leaderboard.service';
import { TeamContextService } from '../team-context.service';
import { TeamToplistService } from './team-toplist.service';
import { ToplistFactoryService } from './toplist-factory.service';
import { mockToplistFactory } from './toplist-factory-mock.test-helpers';

interface TeamRow {
  teamId: number;
  name: string;
  count: number;
  contextSuffix?: string;
}

interface AverageCase {
  resolverName: string;
  method:
    | 'averageTouchdownsScoredByTeam'
    | 'averageTouchdownsConcededByTeam'
    | 'averageCasualtiesCausedByTeam'
    | 'averageCasualtiesSufferedByTeam'
    | 'averageSeriousInjuriesCausedByTeam'
    | 'averageSeriousInjuriesSufferedByTeam'
    | 'averageLastingInjuriesCausedByTeam'
    | 'averageLastingInjuriesSufferedByTeam'
    | 'averageDeathsCausedByTeam'
    | 'averageDeathsSufferedByTeam'
    | 'averageMatchEventsByTeam';
  direction: TeamAverageDirection;
  resolve: (service: TeamToplistService, scope: FactScope) => Promise<unknown>;
}

const cases: AverageCase[] = [
  {
    resolverName: 'resolveAverageTouchdownsScoredDescending',
    method: 'averageTouchdownsScoredByTeam',
    direction: 'desc',
    resolve: (service, scope) =>
      service.resolveAverageTouchdownsScoredDescending(scope),
  },
  {
    resolverName: 'resolveAverageTouchdownsScoredAscending',
    method: 'averageTouchdownsScoredByTeam',
    direction: 'asc',
    resolve: (service, scope) =>
      service.resolveAverageTouchdownsScoredAscending(scope),
  },
  {
    resolverName: 'resolveAverageTouchdownsConcededDescending',
    method: 'averageTouchdownsConcededByTeam',
    direction: 'desc',
    resolve: (service, scope) =>
      service.resolveAverageTouchdownsConcededDescending(scope),
  },
  {
    resolverName: 'resolveAverageTouchdownsConcededAscending',
    method: 'averageTouchdownsConcededByTeam',
    direction: 'asc',
    resolve: (service, scope) =>
      service.resolveAverageTouchdownsConcededAscending(scope),
  },
  {
    resolverName: 'resolveAverageCasualtiesCausedDescending',
    method: 'averageCasualtiesCausedByTeam',
    direction: 'desc',
    resolve: (service, scope) =>
      service.resolveAverageCasualtiesCausedDescending(scope),
  },
  {
    resolverName: 'resolveAverageCasualtiesCausedAscending',
    method: 'averageCasualtiesCausedByTeam',
    direction: 'asc',
    resolve: (service, scope) =>
      service.resolveAverageCasualtiesCausedAscending(scope),
  },
  {
    resolverName: 'resolveAverageCasualtiesSufferedDescending',
    method: 'averageCasualtiesSufferedByTeam',
    direction: 'desc',
    resolve: (service, scope) =>
      service.resolveAverageCasualtiesSufferedDescending(scope),
  },
  {
    resolverName: 'resolveAverageCasualtiesSufferedAscending',
    method: 'averageCasualtiesSufferedByTeam',
    direction: 'asc',
    resolve: (service, scope) =>
      service.resolveAverageCasualtiesSufferedAscending(scope),
  },
  {
    resolverName: 'resolveAverageSeriousInjuriesCausedDescending',
    method: 'averageSeriousInjuriesCausedByTeam',
    direction: 'desc',
    resolve: (service, scope) =>
      service.resolveAverageSeriousInjuriesCausedDescending(scope),
  },
  {
    resolverName: 'resolveAverageSeriousInjuriesCausedAscending',
    method: 'averageSeriousInjuriesCausedByTeam',
    direction: 'asc',
    resolve: (service, scope) =>
      service.resolveAverageSeriousInjuriesCausedAscending(scope),
  },
  {
    resolverName: 'resolveAverageSeriousInjuriesSufferedDescending',
    method: 'averageSeriousInjuriesSufferedByTeam',
    direction: 'desc',
    resolve: (service, scope) =>
      service.resolveAverageSeriousInjuriesSufferedDescending(scope),
  },
  {
    resolverName: 'resolveAverageSeriousInjuriesSufferedAscending',
    method: 'averageSeriousInjuriesSufferedByTeam',
    direction: 'asc',
    resolve: (service, scope) =>
      service.resolveAverageSeriousInjuriesSufferedAscending(scope),
  },
  {
    resolverName: 'resolveAverageLastingInjuriesCausedDescending',
    method: 'averageLastingInjuriesCausedByTeam',
    direction: 'desc',
    resolve: (service, scope) =>
      service.resolveAverageLastingInjuriesCausedDescending(scope),
  },
  {
    resolverName: 'resolveAverageLastingInjuriesCausedAscending',
    method: 'averageLastingInjuriesCausedByTeam',
    direction: 'asc',
    resolve: (service, scope) =>
      service.resolveAverageLastingInjuriesCausedAscending(scope),
  },
  {
    resolverName: 'resolveAverageLastingInjuriesSufferedDescending',
    method: 'averageLastingInjuriesSufferedByTeam',
    direction: 'desc',
    resolve: (service, scope) =>
      service.resolveAverageLastingInjuriesSufferedDescending(scope),
  },
  {
    resolverName: 'resolveAverageLastingInjuriesSufferedAscending',
    method: 'averageLastingInjuriesSufferedByTeam',
    direction: 'asc',
    resolve: (service, scope) =>
      service.resolveAverageLastingInjuriesSufferedAscending(scope),
  },
  {
    resolverName: 'resolveAverageDeathsCausedDescending',
    method: 'averageDeathsCausedByTeam',
    direction: 'desc',
    resolve: (service, scope) =>
      service.resolveAverageDeathsCausedDescending(scope),
  },
  {
    resolverName: 'resolveAverageDeathsCausedAscending',
    method: 'averageDeathsCausedByTeam',
    direction: 'asc',
    resolve: (service, scope) =>
      service.resolveAverageDeathsCausedAscending(scope),
  },
  {
    resolverName: 'resolveAverageDeathsSufferedDescending',
    method: 'averageDeathsSufferedByTeam',
    direction: 'desc',
    resolve: (service, scope) =>
      service.resolveAverageDeathsSufferedDescending(scope),
  },
  {
    resolverName: 'resolveAverageDeathsSufferedAscending',
    method: 'averageDeathsSufferedByTeam',
    direction: 'asc',
    resolve: (service, scope) =>
      service.resolveAverageDeathsSufferedAscending(scope),
  },
  {
    resolverName: 'resolveEventfulMatchesDescending',
    method: 'averageMatchEventsByTeam',
    direction: 'desc',
    resolve: (service, scope) =>
      service.resolveEventfulMatchesDescending(scope),
  },
  {
    resolverName: 'resolveEventfulMatchesAscending',
    method: 'averageMatchEventsByTeam',
    direction: 'asc',
    resolve: (service, scope) => service.resolveEventfulMatchesAscending(scope),
  },
];

describe.each(cases)(
  'TeamToplistService.$resolverName',
  ({ method, direction, resolve }) => {
    let service: TeamToplistService;
    let statistics: MockProxy<TeamsStatisticsService>;
    let averages: MockProxy<TeamAverageStatisticsService>;
    let leaderboard: MockProxy<LeaderboardService>;
    let teamContext: MockProxy<TeamContextService>;

    beforeEach(async () => {
      statistics = mock<TeamsStatisticsService>();
      averages = mock<TeamAverageStatisticsService>();
      leaderboard = mock<LeaderboardService>();
      teamContext = mock<TeamContextService>();
      const moduleRef = await Test.createTestingModule({
        providers: [
          TeamToplistService,
          NumberFormatterService,
          { provide: TeamsStatisticsService, useValue: statistics },
          { provide: TeamAverageStatisticsService, useValue: averages },
          { provide: LeaderboardService, useValue: leaderboard },
          { provide: TeamContextService, useValue: teamContext },
          {
            provide: ToplistFactoryService,
            useValue: mockToplistFactory().factory,
          },
        ],
      }).compile();
      service = moduleRef.get(TeamToplistService);
    });

    function capturedOptions(): ResolveToplistOptions<TeamRow> {
      return defined(
        leaderboard.resolveToplist.mock.calls[0]?.[0],
      ) as unknown as ResolveToplistOptions<TeamRow>;
    }

    it('configures messages and the per-row deepdive button, and returns the reply verbatim', async () => {
      const canned = { embeds: [{ description: 'canned' }] };
      leaderboard.resolveToplist.mockResolvedValueOnce(canned);

      await expect(resolve(service, { leagueId: 9 })).resolves.toBe(canned);
      const options = capturedOptions();
      expect(options.timeoutMessage).toBe(TEAM_AVERAGE_TOPLIST_TIMEOUT_MESSAGE);
      expect(options.noDataMessage).toBe(TEAM_AVERAGE_TOPLIST_NO_DATA_MESSAGE);
      expect(options.entityLink?.customIdPrefix).toBe(
        TEAM_BUTTON_CUSTOM_ID_PREFIX,
      );
      expect(
        options.entityLink?.entityId({ teamId: 7, name: 'x', count: 1 }),
      ).toBe(7);
    });

    it('fetches with the scope and direction, ranks on the average and adds race and coach context', async () => {
      averages[method].mockResolvedValue([
        { teamId: 1, name: '40 grinders', average: 3.42 },
      ]);
      const contextRows: TeamRow[] = [
        { teamId: 1, name: '40 grinders', count: 3.42 },
      ];
      teamContext.attachSuffixes.mockResolvedValue(
        contextRows.map((row) => ({
          ...row,
          contextSuffix: ' (Orc, Skarsnik)',
        })),
      );
      leaderboard.resolveToplist.mockResolvedValueOnce('canned');
      await resolve(service, { eraId: 20 });

      const fetched = await capturedOptions().fetchRows(TOPLIST_FETCH_LIMIT);
      expect(averages[method]).toHaveBeenCalledWith(
        { eraId: 20 },
        direction,
        TOPLIST_FETCH_LIMIT,
      );
      const [inputRows, teamIdOf, contextOptions] = defined(
        teamContext.attachSuffixes.mock.calls[0],
      );
      expect(inputRows).toEqual([
        { teamId: 1, name: '40 grinders', count: 3.42 },
      ]);
      expect(teamIdOf(inputRows[0])).toBe(1);
      expect(contextOptions).toEqual({ includeRace: true, includeCoach: true });
      expect(fetched).toEqual([
        {
          teamId: 1,
          name: '40 grinders',
          count: 3.42,
          contextSuffix: ' (Orc, Skarsnik)',
        },
      ]);
    });

    it('renders the average to two decimals per match', async () => {
      leaderboard.resolveToplist.mockResolvedValueOnce('canned');
      await resolve(service, { leagueId: 9 });
      const { formatRow } = capturedOptions();
      expect(
        formatRow?.({
          teamId: 1,
          name: '40 grinders',
          count: 3.42,
          contextSuffix: ' (Orc, Skarsnik)',
          rank: 1,
        }),
      ).toBe('1. 40 grinders (Orc, Skarsnik) — 3.42 per match');
      expect(
        formatRow?.({ teamId: 2, name: 'Gouged Eye', count: 3, rank: 2 }),
      ).toBe('2. Gouged Eye — 3.00 per match');
    });
  },
);
