import { FACT_SCOPE_ALL_TIME } from '@blood-bowl-tracker/game-data';
import { CoachesQueriesService } from '@blood-bowl-tracker/game-data-queries';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { COACH_BUTTON_CUSTOM_ID_PREFIX } from '../../deepdive/button-custom-ids';
import {
  COACH_ERAS_ACTIVE_TOPLIST_NO_DATA_MESSAGE,
  COACH_ERAS_ACTIVE_TOPLIST_TIMEOUT_MESSAGE,
  COACH_MATCH_GAP_TOPLIST_NO_DATA_MESSAGE,
  COACH_MATCH_GAP_TOPLIST_TIMEOUT_MESSAGE,
  COACH_TOPLIST_NO_DATA_MESSAGE,
  COACH_TOPLIST_TIMEOUT_MESSAGE,
} from '../../error-messages';
import { NumberFormatterService } from '../../shared/number-formatter.service';
import type { ResolveToplistOptions } from '../leaderboard.service';
import {
  LeaderboardService,
  TOPLIST_FETCH_LIMIT,
} from '../leaderboard.service';
import { CoachToplistService } from './coach-toplist.service';
import { ToplistFactoryService } from './toplist-factory.service';
import type { ToplistFactoryMock } from './toplist-factory-mock.test-helpers';
import { mockToplistFactory } from './toplist-factory-mock.test-helpers';

interface CoachRow {
  coachId: number;
  name: string;
  count: number;
}

/** The twenty-two coach toplists the factory builds. */
type CoachFactoryMethod =
  | 'countFoulsCommittedByCoach'
  | 'countFoulsSufferedByCoach'
  | 'countTimesSentOffByCoach'
  | 'countTouchdownsScoredByCoach'
  | 'countCompletionsByCoach'
  | 'countInterceptionsByCoach'
  | 'countDeflectionsByCoach'
  | 'countCasualtiesCausedByCoach'
  | 'countSeriousInjuriesCausedByCoach'
  | 'countLastingInjuriesCausedByCoach'
  | 'countDeathsCausedByCoach'
  | 'countCasualtiesSufferedByCoach'
  | 'countSeriousInjuriesSufferedByCoach'
  | 'countLastingInjuriesSufferedByCoach'
  | 'countDeathsSufferedByCoach'
  | 'countMatchesPlayedByCoach'
  | 'countMatchesWonByCoach'
  | 'countMatchesLostByCoach'
  | 'countMatchesDrawnByCoach'
  | 'countTeamsByCoach'
  | 'countCompetitionsByCoach'
  | 'countTrophiesByCoach';

interface MadeService {
  service: CoachToplistService;
  leaderboard: MockProxy<LeaderboardService>;
  numbers: MockProxy<NumberFormatterService>;
  toplist: ToplistFactoryMock<CoachFactoryMethod, CoachRow>;
}

async function makeService(
  coaches: CoachesQueriesService,
): Promise<MadeService> {
  const leaderboard = mock<LeaderboardService>();
  const numbers = mock<NumberFormatterService>();
  const toplist = mockToplistFactory<CoachFactoryMethod, CoachRow>();
  const moduleRef = await Test.createTestingModule({
    providers: [
      CoachToplistService,
      { provide: CoachesQueriesService, useValue: coaches },
      { provide: LeaderboardService, useValue: leaderboard },
      { provide: NumberFormatterService, useValue: numbers },
      { provide: ToplistFactoryService, useValue: toplist.factory },
    ],
  }).compile();
  return {
    service: moduleRef.get(CoachToplistService),
    leaderboard,
    numbers,
    toplist,
  };
}

interface FactoryCase {
  describeName: string;
  method: CoachFactoryMethod;
  resolve: (service: CoachToplistService) => Promise<unknown>;
  rows: CoachRow[];
  expectedTitle: string;
}

interface HandWrittenCase {
  describeName: string;
  method:
    | 'countErasByCoach'
    | 'getGapBetweenMatchesByCoachDescending'
    | 'getGapBetweenMatchesByCoachAscending'
    | 'getAverageGapBetweenMatchesByCoach';
  resolve: (service: CoachToplistService) => Promise<unknown>;
  rows: CoachRow[];
  expectedTitle: string;
  timeoutMessage: string;
}

const factoryCases: FactoryCase[] = [
  {
    describeName: 'resolveMatchesPlayed',
    method: 'countMatchesPlayedByCoach',
    resolve: (service) => service.resolveMatchesPlayed(FACT_SCOPE_ALL_TIME),
    rows: [
      { coachId: 1, name: 'Roze Madder', count: 9 },
      { coachId: 2, name: 'Grashnak', count: 9 },
      { coachId: 3, name: 'Skabsquik', count: 4 },
    ],
    expectedTitle: 'Coaches by matches played',
  },
  {
    describeName: 'resolveMatchesWon',
    method: 'countMatchesWonByCoach',
    resolve: (service) => service.resolveMatchesWon(FACT_SCOPE_ALL_TIME),
    rows: [
      { coachId: 1, name: 'Roze Madder', count: 6 },
      { coachId: 2, name: 'Grashnak', count: 6 },
      { coachId: 3, name: 'Skabsquik', count: 1 },
    ],
    expectedTitle: 'Coaches by matches won',
  },
  {
    describeName: 'resolveMatchesLost',
    method: 'countMatchesLostByCoach',
    resolve: (service) => service.resolveMatchesLost(FACT_SCOPE_ALL_TIME),
    rows: [
      { coachId: 3, name: 'Skabsquik', count: 8 },
      { coachId: 1, name: 'Roze Madder', count: 2 },
    ],
    expectedTitle: 'Coaches by matches lost',
  },
  {
    describeName: 'resolveMatchesDrawn',
    method: 'countMatchesDrawnByCoach',
    resolve: (service) => service.resolveMatchesDrawn(FACT_SCOPE_ALL_TIME),
    rows: [{ coachId: 2, name: 'Grashnak', count: 3 }],
    expectedTitle: 'Coaches by matches drawn',
  },
  {
    describeName: 'resolveTeams',
    method: 'countTeamsByCoach',
    resolve: (service) => service.resolveTeams(FACT_SCOPE_ALL_TIME),
    rows: [{ coachId: 1, name: 'Roze Madder', count: 3 }],
    expectedTitle: 'Coaches by teams coached',
  },
  {
    describeName: 'resolveCompetitionsPlayed',
    method: 'countCompetitionsByCoach',
    resolve: (service) =>
      service.resolveCompetitionsPlayed(FACT_SCOPE_ALL_TIME),
    rows: [
      { coachId: 1, name: 'Roze Madder', count: 5 },
      { coachId: 2, name: 'Grashnak', count: 2 },
    ],
    expectedTitle: 'Coaches by competitions played',
  },
  {
    describeName: 'resolveFoulsCommitted',
    method: 'countFoulsCommittedByCoach',
    resolve: (service) => service.resolveFoulsCommitted(FACT_SCOPE_ALL_TIME),
    rows: [
      { coachId: 1, name: 'Roze Madder', count: 13 },
      { coachId: 2, name: 'Grashnak', count: 4 },
    ],
    expectedTitle: 'Coaches by fouls committed',
  },
  {
    describeName: 'resolveFoulsSuffered',
    method: 'countFoulsSufferedByCoach',
    resolve: (service) => service.resolveFoulsSuffered(FACT_SCOPE_ALL_TIME),
    rows: [
      { coachId: 1, name: 'Roze Madder', count: 14 },
      { coachId: 2, name: 'Grashnak', count: 5 },
    ],
    expectedTitle: 'Coaches by fouls suffered',
  },
  {
    describeName: 'resolveTimesSentOff',
    method: 'countTimesSentOffByCoach',
    resolve: (service) => service.resolveTimesSentOff(FACT_SCOPE_ALL_TIME),
    rows: [
      { coachId: 1, name: 'Roze Madder', count: 6 },
      { coachId: 2, name: 'Grashnak', count: 2 },
    ],
    expectedTitle: 'Coaches by times sent off',
  },
  {
    describeName: 'resolveTouchdownsScored',
    method: 'countTouchdownsScoredByCoach',
    resolve: (service) => service.resolveTouchdownsScored(FACT_SCOPE_ALL_TIME),
    rows: [
      { coachId: 1, name: 'Roze Madder', count: 42 },
      { coachId: 2, name: 'Grashnak', count: 17 },
    ],
    expectedTitle: 'Coaches by touchdowns scored',
  },
  {
    describeName: 'resolveCompletions',
    method: 'countCompletionsByCoach',
    resolve: (service) => service.resolveCompletions(FACT_SCOPE_ALL_TIME),
    rows: [
      { coachId: 2, name: 'Grashnak', count: 30 },
      { coachId: 1, name: 'Roze Madder', count: 11 },
    ],
    expectedTitle: 'Coaches by completions',
  },
  {
    describeName: 'resolveInterceptions',
    method: 'countInterceptionsByCoach',
    resolve: (service) => service.resolveInterceptions(FACT_SCOPE_ALL_TIME),
    rows: [{ coachId: 3, name: 'Skabsquik', count: 5 }],
    expectedTitle: 'Coaches by interceptions',
  },
  {
    describeName: 'resolveDeflections',
    method: 'countDeflectionsByCoach',
    resolve: (service) => service.resolveDeflections(FACT_SCOPE_ALL_TIME),
    rows: [{ coachId: 1, name: 'Roze Madder', count: 8 }],
    expectedTitle: 'Coaches by deflections',
  },
  {
    describeName: 'resolveCasualtiesCaused',
    method: 'countCasualtiesCausedByCoach',
    resolve: (service) => service.resolveCasualtiesCaused(FACT_SCOPE_ALL_TIME),
    rows: [
      { coachId: 1, name: 'Roze Madder', count: 57 },
      { coachId: 2, name: 'Grashnak', count: 23 },
    ],
    expectedTitle: 'Coaches by casualties inflicted',
  },
  {
    describeName: 'resolveSeriousInjuriesCaused',
    method: 'countSeriousInjuriesCausedByCoach',
    resolve: (service) =>
      service.resolveSeriousInjuriesCaused(FACT_SCOPE_ALL_TIME),
    rows: [{ coachId: 2, name: 'Grashnak', count: 14 }],
    expectedTitle: 'Coaches by serious injuries inflicted',
  },
  {
    describeName: 'resolveLastingInjuriesCaused',
    method: 'countLastingInjuriesCausedByCoach',
    resolve: (service) =>
      service.resolveLastingInjuriesCaused(FACT_SCOPE_ALL_TIME),
    rows: [{ coachId: 3, name: 'Skabsquik', count: 6 }],
    expectedTitle: 'Coaches by lasting injuries inflicted',
  },
  {
    describeName: 'resolveDeathsCaused',
    method: 'countDeathsCausedByCoach',
    resolve: (service) => service.resolveDeathsCaused(FACT_SCOPE_ALL_TIME),
    rows: [{ coachId: 1, name: 'Roze Madder', count: 4 }],
    expectedTitle: 'Coaches by opponents killed',
  },
  {
    describeName: 'resolveCasualtiesSuffered',
    method: 'countCasualtiesSufferedByCoach',
    resolve: (service) =>
      service.resolveCasualtiesSuffered(FACT_SCOPE_ALL_TIME),
    rows: [
      { coachId: 1, name: 'Roze Madder', count: 41 },
      { coachId: 2, name: 'Grashnak', count: 19 },
    ],
    expectedTitle: 'Coaches by casualties suffered',
  },
  {
    describeName: 'resolveSeriousInjuriesSuffered',
    method: 'countSeriousInjuriesSufferedByCoach',
    resolve: (service) =>
      service.resolveSeriousInjuriesSuffered(FACT_SCOPE_ALL_TIME),
    rows: [{ coachId: 2, name: 'Grashnak', count: 11 }],
    expectedTitle: 'Coaches by serious injuries suffered',
  },
  {
    describeName: 'resolveLastingInjuriesSuffered',
    method: 'countLastingInjuriesSufferedByCoach',
    resolve: (service) =>
      service.resolveLastingInjuriesSuffered(FACT_SCOPE_ALL_TIME),
    rows: [{ coachId: 3, name: 'Skabsquik', count: 5 }],
    expectedTitle: 'Coaches by lasting injuries suffered',
  },
  {
    describeName: 'resolveDeathsSuffered',
    method: 'countDeathsSufferedByCoach',
    resolve: (service) => service.resolveDeathsSuffered(FACT_SCOPE_ALL_TIME),
    rows: [{ coachId: 1, name: 'Roze Madder', count: 3 }],
    expectedTitle: 'Coaches by deaths suffered',
  },
  {
    describeName: 'resolveTrophiesWon',
    method: 'countTrophiesByCoach',
    resolve: (service) => service.resolveTrophiesWon(FACT_SCOPE_ALL_TIME),
    rows: [
      { coachId: 1, name: 'Roze Madder', count: 7 },
      { coachId: 2, name: 'Grashnak', count: 1 },
    ],
    expectedTitle: 'Coaches by trophies won',
  },
];

const handWrittenCases: HandWrittenCase[] = [
  {
    describeName: 'resolveErasActive',
    method: 'countErasByCoach',
    resolve: (service) => service.resolveErasActive(),
    rows: [{ coachId: 1, name: 'Roze Madder', count: 3 }],
    expectedTitle: 'Coaches by eras active',
    timeoutMessage: COACH_ERAS_ACTIVE_TOPLIST_TIMEOUT_MESSAGE,
  },
  {
    describeName: 'resolveTimeBetweenMatchesDescending',
    method: 'getGapBetweenMatchesByCoachDescending',
    resolve: (service) =>
      service.resolveTimeBetweenMatchesDescending(FACT_SCOPE_ALL_TIME),
    rows: [
      { coachId: 1, name: 'Roze Madder', count: 91 },
      { coachId: 2, name: 'Grashnak', count: 34 },
    ],
    expectedTitle: 'Coaches by longest time between matches (highest first)',
    timeoutMessage: COACH_MATCH_GAP_TOPLIST_TIMEOUT_MESSAGE,
  },
  {
    describeName: 'resolveTimeBetweenMatchesAscending',
    method: 'getGapBetweenMatchesByCoachAscending',
    resolve: (service) =>
      service.resolveTimeBetweenMatchesAscending(FACT_SCOPE_ALL_TIME),
    rows: [{ coachId: 3, name: 'Skabsquik', count: 6 }],
    expectedTitle: 'Coaches by longest time between matches (lowest first)',
    timeoutMessage: COACH_MATCH_GAP_TOPLIST_TIMEOUT_MESSAGE,
  },
  {
    describeName: 'resolveAverageTimeBetweenMatches',
    method: 'getAverageGapBetweenMatchesByCoach',
    resolve: (service) =>
      service.resolveAverageTimeBetweenMatches(FACT_SCOPE_ALL_TIME),
    rows: [
      { coachId: 2, name: 'Grashnak', count: 7 },
      { coachId: 1, name: 'Roze Madder', count: 30 },
    ],
    expectedTitle: 'Coaches by average time between matches (lowest first)',
    timeoutMessage: COACH_MATCH_GAP_TOPLIST_TIMEOUT_MESSAGE,
  },
];

describe.each(factoryCases)(
  'CoachToplistService.$describeName',
  ({ method, resolve, rows, expectedTitle }) => {
    // The resolver-to-LeaderboardService binding is ToplistFactoryService's
    // job, covered by toplist-factory.service.spec.ts. Here the factory is a
    // mock handing back inert resolvers, so these tests assert only what
    // CoachToplistService itself owns: the options it configures and the
    // resolver it delegates each public method to.
    it('wires the embed title and per-row deepdive button id', async () => {
      const coaches = mock<CoachesQueriesService>();
      const { service, toplist } = await makeService(coaches);
      const canned = {
        embeds: [{ title: 'canned', description: 'canned' }],
      };
      toplist.resolver(method).mockResolvedValueOnce(canned);
      const result = await resolve(service);
      expect(result).toBe(canned);
      const options = toplist.options();
      expect(options.titles[method]).toBe(expectedTitle);
      expect(options.entityLink?.customIdPrefix).toBe(
        COACH_BUTTON_CUSTOM_ID_PREFIX,
      );
      expect(options.entityLink?.entityId(rows[0])).toBe(rows[0].coachId);
    });

    it('delegates to the factory resolver for its own count method, with the coaches service and scope', async () => {
      const coaches = mock<CoachesQueriesService>();
      const { service, toplist } = await makeService(coaches);
      await resolve(service);
      expect(toplist.resolver(method)).toHaveBeenCalledWith(
        coaches,
        FACT_SCOPE_ALL_TIME,
      );
    });

    it('configures the toplist-specific timeout and no-data messages and returns the resolver reply verbatim', async () => {
      const coaches = mock<CoachesQueriesService>();
      const { service, toplist } = await makeService(coaches);
      toplist
        .resolver(method)
        .mockResolvedValueOnce(COACH_TOPLIST_TIMEOUT_MESSAGE);
      const result = await resolve(service);
      expect(result).toBe(COACH_TOPLIST_TIMEOUT_MESSAGE);
      expect(toplist.options().timeoutMessage).toBe(
        COACH_TOPLIST_TIMEOUT_MESSAGE,
      );
      expect(toplist.options().noDataMessage).toBe(
        COACH_TOPLIST_NO_DATA_MESSAGE,
      );
    });
  },
);

describe.each(handWrittenCases)(
  'CoachToplistService.$describeName',
  ({ method, resolve, rows, expectedTitle, timeoutMessage }) => {
    // These resolvers are hand-written on CoachToplistService (they do not fit
    // the factory's (scope, limit) shape), so they still call the mocked
    // LeaderboardService directly.
    it('wires the embed title and per-row deepdive button id', async () => {
      const coaches = mock<CoachesQueriesService>();
      coaches[method].mockResolvedValue(rows);
      const { service, leaderboard } = await makeService(coaches);
      const canned = {
        embeds: [{ title: 'canned', description: 'canned' }],
      };
      leaderboard.resolveToplist.mockResolvedValueOnce(canned);
      const result = await resolve(service);
      expect(result).toBe(canned);
      const options = leaderboard.resolveToplist.mock
        .calls[0][0] as unknown as ResolveToplistOptions<CoachRow>;
      expect(options.title).toBe(expectedTitle);
      expect(options.entityLink?.customIdPrefix).toBe(
        COACH_BUTTON_CUSTOM_ID_PREFIX,
      );
      expect(options.entityLink?.entityId(rows[0])).toBe(rows[0].coachId);
    });

    it('binds fetchRows to a call passing the fetch limit', async () => {
      const coaches = mock<CoachesQueriesService>();
      const queryFn = coaches[method];
      queryFn.mockResolvedValue(rows);
      const { service, leaderboard } = await makeService(coaches);
      leaderboard.resolveToplist.mockImplementation(async (options) => {
        await options.fetchRows(TOPLIST_FETCH_LIMIT);
        return 'canned';
      });
      await resolve(service);
      expect(queryFn.mock.calls[0]?.at(-1)).toBe(TOPLIST_FETCH_LIMIT);
    });

    it('configures the toplist-specific timeout message and returns it verbatim on timeout', async () => {
      const coaches = mock<CoachesQueriesService>();
      coaches[method].mockResolvedValue(rows);
      const { service, leaderboard } = await makeService(coaches);
      leaderboard.resolveToplist.mockResolvedValueOnce(timeoutMessage);
      const result = await resolve(service);
      expect(result).toBe(timeoutMessage);
      expect(leaderboard.resolveToplist).toHaveBeenCalledWith(
        expect.objectContaining({ timeoutMessage }),
      );
    });
  },
);

describe('CoachToplistService.resolveCompetitionsPlayed', () => {
  it('passes the era scope through to the factory resolver', async () => {
    const coaches = mock<CoachesQueriesService>();
    const { service, toplist } = await makeService(coaches);
    await service.resolveCompetitionsPlayed({ eraId: 20 });
    expect(toplist.resolver('countCompetitionsByCoach')).toHaveBeenCalledWith(
      coaches,
      { eraId: 20 },
    );
  });
});

describe('CoachToplistService.resolveErasActive', () => {
  it('passes the fetch limit through to the query', async () => {
    const coaches = mock<CoachesQueriesService>();
    coaches.countErasByCoach.mockResolvedValue([]);
    const { service, leaderboard } = await makeService(coaches);
    leaderboard.resolveToplist.mockImplementation(async (options) => {
      await options.fetchRows(TOPLIST_FETCH_LIMIT);
      return 'canned';
    });
    await service.resolveErasActive();
    expect(coaches.countErasByCoach).toHaveBeenCalledWith(TOPLIST_FETCH_LIMIT);
  });
});

describe('CoachToplistService.resolveFoulsCommitted', () => {
  it('passes the whole scope through to the factory resolver', async () => {
    // The competitionId is forwarded verbatim here on purpose: dropping it is
    // CoachesQueriesService.countFoulsCommittedByCoach's responsibility, covered in
    // its own spec.
    const coaches = mock<CoachesQueriesService>();
    const { service, toplist } = await makeService(coaches);
    await service.resolveFoulsCommitted({ leagueId: 9, eraId: 20 });
    expect(toplist.resolver('countFoulsCommittedByCoach')).toHaveBeenCalledWith(
      coaches,
      { leagueId: 9, eraId: 20 },
    );
  });
});

describe.each([
  ['resolveFoulsSuffered', 'countFoulsSufferedByCoach'],
  ['resolveTimesSentOff', 'countTimesSentOffByCoach'],
  ['resolveTouchdownsScored', 'countTouchdownsScoredByCoach'],
  ['resolveCompletions', 'countCompletionsByCoach'],
  ['resolveInterceptions', 'countInterceptionsByCoach'],
  ['resolveDeflections', 'countDeflectionsByCoach'],
  ['resolveCasualtiesCaused', 'countCasualtiesCausedByCoach'],
  ['resolveSeriousInjuriesCaused', 'countSeriousInjuriesCausedByCoach'],
  ['resolveLastingInjuriesCaused', 'countLastingInjuriesCausedByCoach'],
  ['resolveDeathsCaused', 'countDeathsCausedByCoach'],
  ['resolveCasualtiesSuffered', 'countCasualtiesSufferedByCoach'],
  ['resolveSeriousInjuriesSuffered', 'countSeriousInjuriesSufferedByCoach'],
  ['resolveLastingInjuriesSuffered', 'countLastingInjuriesSufferedByCoach'],
  ['resolveDeathsSuffered', 'countDeathsSufferedByCoach'],
] as const)('CoachToplistService.%s', (resolveName, method) => {
  it('passes the whole scope through to the factory resolver', async () => {
    // Dropping the competitionId is CoachesQueriesService's responsibility,
    // covered in its own spec.
    const coaches = mock<CoachesQueriesService>();
    const { service, toplist } = await makeService(coaches);
    await service[resolveName]({ leagueId: 9, eraId: 20 });
    expect(toplist.resolver(method)).toHaveBeenCalledWith(coaches, {
      leagueId: 9,
      eraId: 20,
    });
  });
});

describe('CoachToplistService time-between-matches rendering', () => {
  it('renders each row through the number formatter', async () => {
    const coaches = mock<CoachesQueriesService>();
    coaches.getGapBetweenMatchesByCoachDescending.mockResolvedValue([]);
    const { service, leaderboard, numbers } = await makeService(coaches);
    numbers.counted.mockReturnValue('91 days');
    leaderboard.resolveToplist.mockResolvedValueOnce('canned');
    await service.resolveTimeBetweenMatchesDescending(FACT_SCOPE_ALL_TIME);
    const options = leaderboard.resolveToplist.mock
      .calls[0][0] as unknown as ResolveToplistOptions<CoachRow>;
    expect(
      options.formatRow?.({
        coachId: 1,
        name: 'Roze Madder',
        count: 91,
        rank: 1,
      }),
    ).toBe('1. Roze Madder — 91 days');
    expect(numbers.counted).toHaveBeenCalledWith(91, 'day');
  });

  it('renders the average toplist rows through the same formatter', async () => {
    const coaches = mock<CoachesQueriesService>();
    coaches.getAverageGapBetweenMatchesByCoach.mockResolvedValue([]);
    const { service, leaderboard, numbers } = await makeService(coaches);
    numbers.counted.mockReturnValue('1 day');
    leaderboard.resolveToplist.mockResolvedValueOnce('canned');
    await service.resolveAverageTimeBetweenMatches(FACT_SCOPE_ALL_TIME);
    const options = leaderboard.resolveToplist.mock
      .calls[0][0] as unknown as ResolveToplistOptions<CoachRow>;
    expect(
      options.formatRow?.({
        coachId: 3,
        name: 'Skabsquik',
        count: 1,
        rank: 2,
      }),
    ).toBe('2. Skabsquik — 1 day');
  });

  it('passes the league and era scope through to the ascending-gap query', async () => {
    const coaches = mock<CoachesQueriesService>();
    coaches.getGapBetweenMatchesByCoachAscending.mockResolvedValue([]);
    const { service, leaderboard } = await makeService(coaches);
    leaderboard.resolveToplist.mockImplementation(async (options) => {
      await options.fetchRows(TOPLIST_FETCH_LIMIT);
      return 'canned';
    });
    await service.resolveTimeBetweenMatchesAscending({
      leagueId: 9,
      eraId: 20,
    });
    expect(coaches.getGapBetweenMatchesByCoachAscending).toHaveBeenCalledWith(
      { leagueId: 9, eraId: 20 },
      TOPLIST_FETCH_LIMIT,
    );
  });

  it('uses the match-gap no-data message for an empty toplist', async () => {
    const coaches = mock<CoachesQueriesService>();
    coaches.getAverageGapBetweenMatchesByCoach.mockResolvedValue([]);
    const { service, leaderboard } = await makeService(coaches);
    leaderboard.resolveToplist.mockResolvedValueOnce('canned');
    await service.resolveAverageTimeBetweenMatches(FACT_SCOPE_ALL_TIME);
    expect(leaderboard.resolveToplist).toHaveBeenCalledWith(
      expect.objectContaining({
        noDataMessage: COACH_MATCH_GAP_TOPLIST_NO_DATA_MESSAGE,
      }),
    );
  });

  it('uses the eras-active no-data message for an empty toplist', async () => {
    const { service, leaderboard } =
      await makeService(mock<CoachesQueriesService>());
    leaderboard.resolveToplist.mockResolvedValueOnce('canned');
    await service.resolveErasActive();
    expect(leaderboard.resolveToplist).toHaveBeenCalledWith(
      expect.objectContaining({
        noDataMessage: COACH_ERAS_ACTIVE_TOPLIST_NO_DATA_MESSAGE,
      }),
    );
  });
});

describe('CoachToplistService.resolveTrophiesWon', () => {
  it('passes the competition scope through to the factory resolver', async () => {
    // Unlike the other coach toplists, this fact is competition-scopable:
    // a trophy award belongs to a competition.
    const coaches = mock<CoachesQueriesService>();
    const { service, toplist } = await makeService(coaches);
    await service.resolveTrophiesWon({ leagueId: 9, competitionId: 30 });
    expect(toplist.resolver('countTrophiesByCoach')).toHaveBeenCalledWith(
      coaches,
      { leagueId: 9, competitionId: 30 },
    );
  });
});
