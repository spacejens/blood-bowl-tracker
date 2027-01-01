import type { FactScope } from '@blood-bowl-tracker/game-data';
import {
  CompetitionsService,
  FACT_SCOPE_ALL_TIME,
} from '@blood-bowl-tracker/game-data';
import type {
  NominationCounts,
  TrophyAwardRecipientCounts,
} from '@blood-bowl-tracker/game-data-queries';
import {
  CoachesQueriesService,
  CompetitionGroupsQueriesService,
  CompetitionsQueriesService,
  ErasQueriesService,
  ExternalSystemsQueriesService,
  KeywordsQueriesService,
  LeaguesQueriesService,
  MatchesQueriesService,
  NominationsQueriesService,
  PlayersQueriesService,
  PositionsQueriesService,
  RacesQueriesService,
  RulesSetsQueriesService,
  SkillsQueriesService,
  TeamsQueriesService,
  TrophiesQueriesService,
  TrophyAwardsQueriesService,
} from '@blood-bowl-tracker/game-data-queries';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mock, type MockProxy } from 'vitest-mock-extended';

import { DatabaseTimeoutService } from '../../database-timeout.service';
import {
  mockDatabaseTimeout,
  stubDatabaseTimeoutOnce,
} from '../../database-timeout-mock.test-helpers';
import {
  STATS_SUMMARY_ALL_TIME_TIMEOUT_MESSAGE,
  STATS_SUMMARY_COMPETITION_NOT_FOUND_MESSAGE,
  STATS_SUMMARY_COMPETITION_TIMEOUT_MESSAGE,
  STATS_SUMMARY_ERA_TIMEOUT_MESSAGE,
  STATS_SUMMARY_LEAGUE_TIMEOUT_MESSAGE,
} from '../../error-messages';
import { NumberFormatterService } from '../../shared/number-formatter.service';
import { StatsSummaryFactsService } from './stats-summary.service';
import { StatsSummaryEmbedService } from './stats-summary-embed.service';
import { expectTimeoutFallback } from './toplist.test-helpers';

function nominationsReturning(
  counts: NominationCounts,
): MockProxy<NominationsQueriesService> {
  const nominations = mock<NominationsQueriesService>();
  nominations.countByNominator.mockResolvedValue(counts);
  return nominations;
}

function trophyAwardsReturning(
  counts: TrophyAwardRecipientCounts,
): MockProxy<TrophyAwardsQueriesService> {
  const trophyAwards = mock<TrophyAwardsQueriesService>();
  trophyAwards.countByRecipientKind.mockResolvedValue(counts);
  return trophyAwards;
}

interface ServiceOverrides {
  leagues?: Partial<Record<string, unknown>>;
  externalSystems?: Partial<Record<string, unknown>>;
  rulesSets?: Partial<Record<string, unknown>>;
  races?: Partial<Record<string, unknown>>;
  positions?: Partial<Record<string, unknown>>;
  skills?: Partial<Record<string, unknown>>;
  keywords?: Partial<Record<string, unknown>>;
  coaches?: Partial<Record<string, unknown>>;
  eras?: Partial<Record<string, unknown>>;
  competitions?: Partial<Record<string, unknown>>;
  competitionsQueries?: Partial<Record<string, unknown>>;
  competitionGroupsQueries?: Partial<Record<string, unknown>>;
  trophies?: Partial<Record<string, unknown>>;
  trophyAwards?: MockProxy<TrophyAwardsQueriesService>;
  nominations?: MockProxy<NominationsQueriesService>;
  teams?: Partial<Record<string, unknown>>;
  players?: Partial<Record<string, unknown>>;
  matches?: MockProxy<MatchesQueriesService> | Partial<Record<string, unknown>>;
}

let databaseTimeout: MockProxy<DatabaseTimeoutService>;

beforeEach(() => {
  databaseTimeout = mockDatabaseTimeout();
  // Tests that need the timeout branch override this per-call.
});

async function makeService(
  overrides: ServiceOverrides = {},
): Promise<StatsSummaryFactsService> {
  const moduleRef = await Test.createTestingModule({
    providers: [
      StatsSummaryFactsService,
      NumberFormatterService,
      StatsSummaryEmbedService,
      {
        provide: LeaguesQueriesService,
        useValue: overrides.leagues ?? {},
      },
      {
        provide: ExternalSystemsQueriesService,
        useValue: overrides.externalSystems ?? {},
      },
      {
        provide: RulesSetsQueriesService,
        useValue: overrides.rulesSets ?? {},
      },
      {
        provide: RacesQueriesService,
        useValue: overrides.races ?? {},
      },
      {
        provide: PositionsQueriesService,
        useValue: overrides.positions ?? {},
      },
      {
        provide: SkillsQueriesService,
        useValue: overrides.skills ?? {},
      },
      {
        provide: KeywordsQueriesService,
        useValue: overrides.keywords ?? {},
      },
      {
        provide: CoachesQueriesService,
        useValue: overrides.coaches ?? {},
      },
      {
        provide: ErasQueriesService,
        useValue: overrides.eras ?? {},
      },
      {
        provide: CompetitionsService,
        useValue: overrides.competitions ?? {},
      },
      {
        provide: CompetitionsQueriesService,
        useValue: overrides.competitionsQueries ?? {},
      },
      {
        provide: CompetitionGroupsQueriesService,
        useValue: overrides.competitionGroupsQueries ?? {},
      },
      {
        provide: TrophiesQueriesService,
        useValue: overrides.trophies ?? {},
      },
      {
        provide: TrophyAwardsQueriesService,
        useValue: overrides.trophyAwards ?? mock<TrophyAwardsQueriesService>(),
      },
      {
        provide: NominationsQueriesService,
        useValue: overrides.nominations ?? mock<NominationsQueriesService>(),
      },
      {
        provide: TeamsQueriesService,
        useValue: overrides.teams ?? {},
      },
      {
        provide: PlayersQueriesService,
        useValue: overrides.players ?? {},
      },
      {
        provide: MatchesQueriesService,
        useValue: overrides.matches ?? {},
      },
      { provide: DatabaseTimeoutService, useValue: databaseTimeout },
    ],
  }).compile();
  return moduleRef.get(StatsSummaryFactsService);
}

function makeAllTimeService(
  overrides: ServiceOverrides = {},
): Promise<StatsSummaryFactsService> {
  return makeService({
    leagues: { countAll: vi.fn().mockResolvedValue(3) },
    externalSystems: { countAll: vi.fn().mockResolvedValue(2) },
    rulesSets: { countAll: vi.fn().mockResolvedValue(5) },
    races: { countAll: vi.fn().mockResolvedValue(24) },
    positions: { countAll: vi.fn().mockResolvedValue(120) },
    skills: { countAll: vi.fn().mockResolvedValue(412) },
    keywords: { countAll: vi.fn().mockResolvedValue(48) },
    coaches: { countAll: vi.fn().mockResolvedValue(42) },
    eras: { countAll: vi.fn().mockResolvedValue(15) },
    competitionsQueries: {
      countAll: vi.fn().mockResolvedValue(12),
      countByType: vi.fn((t: string) =>
        Promise.resolve(t === 'season' ? 8 : 4),
      ),
    },
    competitionGroupsQueries: { countAll: vi.fn().mockResolvedValue(14) },
    trophies: { countAll: vi.fn().mockResolvedValue(58) },
    trophyAwards: trophyAwardsReturning({ teamAwards: 800, playerAwards: 440 }),
    nominations: nominationsReturning({ byUsers: 8, byBot: 4 }),
    teams: { countAll: vi.fn().mockResolvedValue(87) },
    players: { countAll: vi.fn().mockResolvedValue(640) },
    matches: {
      countByStatus: vi
        .fn()
        .mockResolvedValue({ planned: 6, scheduled: 4, played: 1230 }),
      countMatchEvents: vi.fn().mockResolvedValue(5200),
    },
    ...overrides,
  });
}

describe('StatsSummaryFactsService.resolve', () => {
  it('renders one embed row per entity type in the specified order with thousands separators', async () => {
    const service = await makeAllTimeService();
    const result = await service.resolve(FACT_SCOPE_ALL_TIME);
    expect(result).toEqual({
      embeds: [
        {
          title: 'Statistics',
          description: [
            'Leagues: 3',
            'Eras: 15',
            'External systems: 2',
            'Rules sets: 5',
            'Races: 24',
            'Positions: 120',
            'Skills: 412',
            'Keywords: 48',
            'Coaches: 42',
            'Competitions: 12 (8 seasons, 4 cups)',
            'Competition groups: 14',
            'Trophies: 58',
            'Trophy awards: 1,240 (800 team, 440 player)',
            'Season MVP nominations: 12 (8 by users, 4 by the bot)',
            'Teams: 87',
            'Players: 640',
            'Matches: 1,240 (6 planned, 4 scheduled, 1,230 played)',
            'Match events: 5,200',
          ].join('\n'),
        },
      ],
    });
  });

  it('uses singular nouns when there is exactly one season and one cup', async () => {
    const service = await makeAllTimeService({
      competitionsQueries: {
        countAll: vi.fn().mockResolvedValue(2),
        countByType: vi.fn().mockResolvedValue(1),
      },
    });
    const result = await service.resolve(FACT_SCOPE_ALL_TIME);
    const description = defined(
      (result as { embeds: { description: string }[] }).embeds[0],
    ).description;
    expect(description).toContain('Competitions: 2 (1 season, 1 cup)');
  });

  it('falls back to the all-time timeout message when a count does not respond in time', async () => {
    // The real timeout race is DatabaseTimeoutService's own responsibility
    // (covered by database-timeout.service.spec.ts); here databaseTimeout is a
    // mock, so this stubs its timeout branch directly rather than waiting on a
    // real timer.
    stubDatabaseTimeoutOnce(databaseTimeout);
    await expectTimeoutFallback(
      (service: Promise<StatsSummaryFactsService>) =>
        service.then((s) => s.resolve(FACT_SCOPE_ALL_TIME)),
      () =>
        makeAllTimeService({
          matches: {
            countByStatus: vi
              .fn()
              .mockReturnValue(new Promise(() => undefined)),
            countMatchEvents: vi.fn().mockResolvedValue(0),
          },
        }),
      STATS_SUMMARY_ALL_TIME_TIMEOUT_MESSAGE,
    );
  });
});

function makeEraService(
  overrides: ServiceOverrides = {},
): Promise<StatsSummaryFactsService> {
  return makeService({
    leagues: { countAll: vi.fn() },
    externalSystems: { countByEra: vi.fn().mockResolvedValue(7) },
    rulesSets: { countAll: vi.fn() },
    races: { countByEra: vi.fn().mockResolvedValue(10) },
    positions: { countByEra: vi.fn().mockResolvedValue(50) },
    skills: { countByEra: vi.fn().mockResolvedValue(37) },
    keywords: { countByEra: vi.fn().mockResolvedValue(31) },
    coaches: { countByEra: vi.fn().mockResolvedValue(6) },
    eras: { getRulesSetNames: vi.fn().mockResolvedValue(['BB2020', 'BB2016']) },
    competitionsQueries: {
      countByEra: vi.fn().mockResolvedValue(14),
      countByType: vi.fn((t: string) =>
        Promise.resolve(t === 'season' ? 9 : 5),
      ),
    },
    competitionGroupsQueries: { countByEra: vi.fn().mockResolvedValue(4) },
    trophies: { countByEra: vi.fn().mockResolvedValue(13) },
    trophyAwards: trophyAwardsReturning({ teamAwards: 20, playerAwards: 11 }),
    nominations: nominationsReturning({ byUsers: 6, byBot: 3 }),
    teams: { countByEra: vi.fn().mockResolvedValue(12) },
    players: { countByEra: vi.fn().mockResolvedValue(140) },
    matches: {
      countByStatus: vi
        .fn()
        .mockResolvedValue({ planned: 2, scheduled: 1, played: 27 }),
      countMatchEventsByEra: vi.fn().mockResolvedValue(500),
    },
    ...overrides,
  });
}

describe('StatsSummaryFactsService.resolve era-filtered', () => {
  it('renders the era-scoped lines, showing leagues/eras as 1 and replacing external systems and rules sets', async () => {
    const scope: FactScope = { eraId: 5 };
    const service = await makeEraService();
    const result = await service.resolve(scope);
    expect(result).toEqual({
      embeds: [
        {
          title: 'Statistics',
          description: [
            'Leagues: 1',
            'Eras: 1',
            'External systems: 7',
            'Rules sets: 2',
            'Races: 10',
            'Positions: 50',
            'Skills: 37',
            'Keywords: 31',
            'Coaches: 6',
            'Competitions: 14 (9 seasons, 5 cups)',
            'Competition groups: 4',
            'Trophies: 13',
            'Trophy awards: 31 (20 team, 11 player)',
            'Season MVP nominations: 9 (6 by users, 3 by the bot)',
            'Teams: 12',
            'Players: 140',
            'Matches: 30 (2 planned, 1 scheduled, 27 played)',
            'Match events: 500',
          ].join('\n'),
        },
      ],
    });
  });

  it('renders "0" for the rules sets line when the era has no rules sets', async () => {
    const scope: FactScope = { eraId: 5 };
    const service = await makeEraService({
      eras: { getRulesSetNames: vi.fn().mockResolvedValue([]) },
    });
    const result = await service.resolve(scope);
    const description = defined(
      (result as { embeds: { description: string }[] }).embeds[0],
    ).description;
    expect(description).toContain('Rules sets: 0');
  });

  it('scopes external systems by era (excluding the Name system via countByEra)', async () => {
    const countByEra = vi.fn().mockResolvedValue(2);
    const scope: FactScope = { eraId: 5 };
    const service = await makeEraService({ externalSystems: { countByEra } });
    await service.resolve(scope);
    expect(countByEra).toHaveBeenCalledWith(5);
  });

  it('scopes the new catalogue and competition-track counts by era', async () => {
    const skillsCount = vi.fn().mockResolvedValue(37);
    const keywordsCount = vi.fn().mockResolvedValue(31);
    const groupsCount = vi.fn().mockResolvedValue(3);
    const trophiesCount = vi.fn().mockResolvedValue(12);
    const scope: FactScope = { eraId: 5 };
    const service = await makeEraService({
      skills: { countByEra: skillsCount },
      keywords: { countByEra: keywordsCount },
      competitionGroupsQueries: { countByEra: groupsCount },
      trophies: { countByEra: trophiesCount },
    });

    await service.resolve(scope);

    expect(skillsCount).toHaveBeenCalledWith(5);
    expect(keywordsCount).toHaveBeenCalledWith(5);
    expect(groupsCount).toHaveBeenCalledWith(5);
    expect(trophiesCount).toHaveBeenCalledWith(5);
  });

  it('falls back to the stunned message when an era count times out', async () => {
    const scope: FactScope = { eraId: 5 };
    stubDatabaseTimeoutOnce(databaseTimeout);
    await expectTimeoutFallback(
      (service: Promise<StatsSummaryFactsService>) =>
        service.then((s) => s.resolve(scope)),
      () =>
        makeEraService({
          matches: {
            countByStatus: vi
              .fn()
              .mockReturnValue(new Promise(() => undefined)),
            countMatchEventsByEra: vi.fn().mockResolvedValue(0),
          },
        }),
      STATS_SUMMARY_ERA_TIMEOUT_MESSAGE,
    );
  });
});

function makeCompetitionService(
  overrides: ServiceOverrides = {},
): Promise<StatsSummaryFactsService> {
  return makeService({
    leagues: { countAll: vi.fn() },
    externalSystems: { countByCompetition: vi.fn().mockResolvedValue(2) },
    rulesSets: { countAll: vi.fn() },
    races: { countByCompetition: vi.fn().mockResolvedValue(4) },
    positions: { countByCompetition: vi.fn().mockResolvedValue(20) },
    skills: { countByCompetition: vi.fn().mockResolvedValue(37) },
    keywords: { countByCompetition: vi.fn().mockResolvedValue(31) },
    coaches: { countByCompetition: vi.fn().mockResolvedValue(6) },
    eras: { getRulesSetNames: vi.fn().mockResolvedValue(['BB2020']) },
    competitions: {
      findById: vi.fn().mockResolvedValue({
        id: 7,
        name: 'Major Season 24',
        type: 'season',
        eraId: 5,
      }),
    },
    competitionGroupsQueries: {},
    trophies: { countByCompetition: vi.fn().mockResolvedValue(11) },
    trophyAwards: trophyAwardsReturning({ teamAwards: 4, playerAwards: 9 }),
    nominations: nominationsReturning({ byUsers: 2, byBot: 1 }),
    teams: { countByCompetition: vi.fn().mockResolvedValue(8) },
    players: { countByCompetition: vi.fn().mockResolvedValue(90) },
    matches: {
      countByStatus: vi
        .fn()
        .mockResolvedValue({ planned: 15, scheduled: 0, played: 0 }),
      countMatchEventsByCompetition: vi.fn().mockResolvedValue(250),
    },
    ...overrides,
  });
}

describe('StatsSummaryFactsService.resolve competition-filtered', () => {
  it('renders competition-scoped lines with leagues/eras/competitions as 1 and a season breakdown', async () => {
    const scope: FactScope = { competitionId: 7 };
    const service = await makeCompetitionService();
    const result = await service.resolve(scope);
    expect(result).toEqual({
      embeds: [
        {
          title: 'Statistics',
          description: [
            'Leagues: 1',
            'Eras: 1',
            'External systems: 2',
            'Rules sets: 1',
            'Races: 4',
            'Positions: 20',
            'Skills: 37',
            'Keywords: 31',
            'Coaches: 6',
            'Competitions: 1 (1 season, 0 cups)',
            'Competition groups: 1',
            'Trophies: 11',
            'Trophy awards: 13 (4 team, 9 player)',
            'Season MVP nominations: 3 (2 by users, 1 by the bot)',
            'Teams: 8',
            'Players: 90',
            'Matches: 15 (15 planned, 0 scheduled, 0 played)',
            'Match events: 250',
          ].join('\n'),
        },
      ],
    });
  });

  it('shows a cup breakdown when the competition type is cup', async () => {
    const scope: FactScope = { competitionId: 8 };
    const service = await makeCompetitionService({
      competitions: {
        findById: vi.fn().mockResolvedValue({
          id: 8,
          name: 'Spike Cup',
          type: 'cup',
          eraId: 5,
        }),
      },
    });
    const result = await service.resolve(scope);
    const description = defined(
      (result as { embeds: { description: string }[] }).embeds[0],
    ).description;
    expect(description).toContain('Competitions: 1 (0 seasons, 1 cup)');
  });

  it('reuses the era rules-set names keyed by the competition era', async () => {
    const getRulesSetNames = vi.fn().mockResolvedValue(['BB2020']);
    const scope: FactScope = { competitionId: 7 };
    const service = await makeCompetitionService({
      eras: { getRulesSetNames },
    });
    await service.resolve(scope);
    expect(getRulesSetNames).toHaveBeenCalledWith(5);
  });

  it('scopes skills, keywords and trophies by competition and shows one competition group', async () => {
    const skillsCount = vi.fn().mockResolvedValue(37);
    const keywordsCount = vi.fn().mockResolvedValue(31);
    const trophiesCount = vi.fn().mockResolvedValue(4);
    const scope: FactScope = { competitionId: 7 };
    const service = await makeCompetitionService({
      skills: { countByCompetition: skillsCount },
      keywords: { countByCompetition: keywordsCount },
      trophies: { countByCompetition: trophiesCount },
    });

    const result = await service.resolve(scope);

    expect(skillsCount).toHaveBeenCalledWith(7);
    expect(keywordsCount).toHaveBeenCalledWith(7);
    expect(trophiesCount).toHaveBeenCalledWith(7);
    const description = defined(
      (result as { embeds: { description: string }[] }).embeds[0],
    ).description;
    expect(description).toContain('Competition groups: 1');
  });

  it('returns the fallback message when the competition cannot be found', async () => {
    const scope: FactScope = { competitionId: 999 };
    const service = await makeCompetitionService({
      competitions: { findById: vi.fn().mockResolvedValue(undefined) },
    });
    const result = await service.resolve(scope);
    expect(result).toBe(STATS_SUMMARY_COMPETITION_NOT_FOUND_MESSAGE);
  });

  it('falls back to the stunned message when a competition count times out', async () => {
    const scope: FactScope = { competitionId: 7 };
    stubDatabaseTimeoutOnce(databaseTimeout);
    await expectTimeoutFallback(
      (service: Promise<StatsSummaryFactsService>) =>
        service.then((s) => s.resolve(scope)),
      () =>
        makeCompetitionService({
          matches: {
            countByStatus: vi
              .fn()
              .mockReturnValue(new Promise(() => undefined)),
            countMatchEventsByCompetition: vi.fn().mockResolvedValue(0),
          },
        }),
      STATS_SUMMARY_COMPETITION_TIMEOUT_MESSAGE,
    );
  });
});

function makeLeagueService(
  overrides: ServiceOverrides = {},
): Promise<StatsSummaryFactsService> {
  return makeService({
    leagues: { countAll: vi.fn() },
    externalSystems: { countByLeague: vi.fn().mockResolvedValue(7) },
    rulesSets: { countAll: vi.fn() },
    races: { countByLeague: vi.fn().mockResolvedValue(18) },
    positions: { countByLeague: vi.fn().mockResolvedValue(90) },
    skills: { countByLeague: vi.fn().mockResolvedValue(61) },
    keywords: { countByLeague: vi.fn().mockResolvedValue(44) },
    coaches: { countByLeague: vi.fn().mockResolvedValue(10) },
    eras: {
      countByLeague: vi.fn().mockResolvedValue(4),
      getRulesSetNamesByLeague: vi.fn().mockResolvedValue(['BB2016', 'BB2020']),
    },
    competitionsQueries: {
      countByLeague: vi.fn().mockResolvedValue(9),
      countByType: vi.fn((t: string) =>
        Promise.resolve(t === 'season' ? 6 : 3),
      ),
    },
    competitionGroupsQueries: { countByLeague: vi.fn().mockResolvedValue(5) },
    trophies: { countByLeague: vi.fn().mockResolvedValue(21) },
    trophyAwards: trophyAwardsReturning({ teamAwards: 50, playerAwards: 25 }),
    nominations: nominationsReturning({ byUsers: 7, byBot: 0 }),
    teams: { countByLeague: vi.fn().mockResolvedValue(22) },
    players: { countByLeague: vi.fn().mockResolvedValue(260) },
    matches: {
      countByStatus: vi
        .fn()
        .mockResolvedValue({ planned: 0, scheduled: 3, played: 67 }),
      countMatchEventsByLeague: vi.fn().mockResolvedValue(900),
    },
    ...overrides,
  });
}

describe('StatsSummaryFactsService.resolve league-filtered', () => {
  it('renders the league-scoped lines, showing leagues as 1 and the league era count', async () => {
    const scope: FactScope = { leagueId: 9 };
    const service = await makeLeagueService();
    const result = await service.resolve(scope);
    expect(result).toEqual({
      embeds: [
        {
          title: 'Statistics',
          description: [
            'Leagues: 1',
            'Eras: 4',
            'External systems: 7',
            'Rules sets: 2',
            'Races: 18',
            'Positions: 90',
            'Skills: 61',
            'Keywords: 44',
            'Coaches: 10',
            'Competitions: 9 (6 seasons, 3 cups)',
            'Competition groups: 5',
            'Trophies: 21',
            'Trophy awards: 75 (50 team, 25 player)',
            'Season MVP nominations: 7 (7 by users, 0 by the bot)',
            'Teams: 22',
            'Players: 260',
            'Matches: 70 (0 planned, 3 scheduled, 67 played)',
            'Match events: 900',
          ].join('\n'),
        },
      ],
    });
  });

  it('renders "0" for the rules sets line when the league has no rules sets', async () => {
    const scope: FactScope = { leagueId: 9 };
    const service = await makeLeagueService({
      eras: {
        countByLeague: vi.fn().mockResolvedValue(0),
        getRulesSetNamesByLeague: vi.fn().mockResolvedValue([]),
      },
    });
    const result = await service.resolve(scope);
    const description = defined(
      (result as { embeds: { description: string }[] }).embeds[0],
    ).description;
    expect(description).toContain('Rules sets: 0');
  });

  it('scopes external systems by league (excluding the Name system via countByLeague)', async () => {
    const countByLeague = vi.fn().mockResolvedValue(3);
    const scope: FactScope = { leagueId: 9 };
    const service = await makeLeagueService({
      externalSystems: { countByLeague },
    });
    await service.resolve(scope);
    expect(countByLeague).toHaveBeenCalledWith(9);
  });

  it('scopes the new catalogue and competition-track counts by league', async () => {
    const skillsCount = vi.fn().mockResolvedValue(61);
    const keywordsCount = vi.fn().mockResolvedValue(44);
    const groupsCount = vi.fn().mockResolvedValue(5);
    const trophiesCount = vi.fn().mockResolvedValue(21);
    const scope: FactScope = { leagueId: 9 };
    const service = await makeLeagueService({
      skills: { countByLeague: skillsCount },
      keywords: { countByLeague: keywordsCount },
      competitionGroupsQueries: { countByLeague: groupsCount },
      trophies: { countByLeague: trophiesCount },
    });

    await service.resolve(scope);

    expect(skillsCount).toHaveBeenCalledWith(9);
    expect(keywordsCount).toHaveBeenCalledWith(9);
    expect(groupsCount).toHaveBeenCalledWith(9);
    expect(trophiesCount).toHaveBeenCalledWith(9);
  });

  it('falls back to the stunned message when a league count times out', async () => {
    const scope: FactScope = { leagueId: 9 };
    stubDatabaseTimeoutOnce(databaseTimeout);
    await expectTimeoutFallback(
      (service: Promise<StatsSummaryFactsService>) =>
        service.then((s) => s.resolve(scope)),
      () =>
        makeLeagueService({
          matches: {
            countByStatus: vi
              .fn()
              .mockReturnValue(new Promise(() => undefined)),
            countMatchEventsByLeague: vi.fn().mockResolvedValue(0),
          },
        }),
      STATS_SUMMARY_LEAGUE_TIMEOUT_MESSAGE,
    );
  });
});

describe('StatsSummaryFactsService.resolve nominations', () => {
  it.each([
    {
      view: 'all-time',
      make: makeAllTimeService,
      scope: FACT_SCOPE_ALL_TIME,
      expectedArgs: [],
    },
    {
      view: 'era',
      make: makeEraService,
      scope: { eraId: 5 },
      expectedArgs: [{ eraId: 5 }],
    },
    {
      view: 'competition',
      make: makeCompetitionService,
      scope: { competitionId: 7 },
      expectedArgs: [{ competitionId: 7 }],
    },
    {
      view: 'league',
      make: makeLeagueService,
      scope: { leagueId: 9 },
      expectedArgs: [{ leagueId: 9 }],
    },
  ])(
    'counts nominations in the scope of the $view view',
    async ({ make, scope, expectedArgs }) => {
      const nominations = nominationsReturning({ byUsers: 1, byBot: 1 });
      const service = await make({ nominations });

      await service.resolve(scope);

      expect(nominations.countByNominator.mock.calls).toEqual([expectedArgs]);
    },
  );

  it.each([
    {
      counts: { byUsers: 0, byBot: 0 },
      line: 'Season MVP nominations: 0 (0 by users, 0 by the bot)',
    },
    {
      counts: { byUsers: 1234, byBot: 5678 },
      line: 'Season MVP nominations: 6,912 (1,234 by users, 5,678 by the bot)',
    },
  ])('renders "$line"', async ({ counts, line }) => {
    const service = await makeAllTimeService({
      nominations: nominationsReturning(counts),
    });

    const result = await service.resolve(FACT_SCOPE_ALL_TIME);

    const description = defined(
      (result as { embeds: { description: string }[] }).embeds[0],
    ).description;
    expect(description.split('\n')).toContain(line);
  });
});

describe('StatsSummaryFactsService.resolve trophy awards', () => {
  it.each([
    { view: 'all-time', make: makeAllTimeService, scope: FACT_SCOPE_ALL_TIME },
    { view: 'era', make: makeEraService, scope: { eraId: 5 } },
    {
      view: 'competition',
      make: makeCompetitionService,
      scope: { competitionId: 7 },
    },
    { view: 'league', make: makeLeagueService, scope: { leagueId: 9 } },
  ])(
    'counts trophy awards in the scope of the $view view, showing zeros',
    async ({ make, scope }) => {
      const trophyAwards = trophyAwardsReturning({
        teamAwards: 0,
        playerAwards: 0,
      });
      const service = await make({ trophyAwards });

      const result = await service.resolve(scope);

      expect(trophyAwards.countByRecipientKind.mock.calls).toEqual([[scope]]);
      const description = defined(
        (result as { embeds: { description: string }[] }).embeds[0],
      ).description;
      expect(description.split('\n')).toContain(
        'Trophy awards: 0 (0 team, 0 player)',
      );
    },
  );
});

describe('StatsSummaryFactsService.resolve matches', () => {
  it.each([
    { view: 'all-time', make: makeAllTimeService, scope: FACT_SCOPE_ALL_TIME },
    { view: 'era', make: makeEraService, scope: { eraId: 5 } },
    {
      view: 'competition',
      make: makeCompetitionService,
      scope: { competitionId: 7 },
    },
    { view: 'league', make: makeLeagueService, scope: { leagueId: 9 } },
  ])(
    'counts matches in the scope of the $view view',
    async ({ make, scope }) => {
      const matches = mock<MatchesQueriesService>();
      matches.countByStatus.mockResolvedValue({
        planned: 1,
        scheduled: 1,
        played: 1,
      });
      matches.countMatchEvents.mockResolvedValue(0);
      matches.countMatchEventsByEra.mockResolvedValue(0);
      matches.countMatchEventsByCompetition.mockResolvedValue(0);
      matches.countMatchEventsByLeague.mockResolvedValue(0);
      const service = await make({ matches });

      await service.resolve(scope);

      expect(matches.countByStatus.mock.calls).toEqual([[scope]]);
    },
  );

  it('shows every part when there are no matches', async () => {
    const matches = mock<MatchesQueriesService>();
    matches.countByStatus.mockResolvedValue({
      planned: 0,
      scheduled: 0,
      played: 0,
    });
    matches.countMatchEvents.mockResolvedValue(0);
    const service = await makeAllTimeService({ matches });

    const result = await service.resolve(FACT_SCOPE_ALL_TIME);

    const description = defined(
      (result as { embeds: { description: string }[] }).embeds[0],
    ).description;
    expect(description.split('\n')).toContain(
      'Matches: 0 (0 planned, 0 scheduled, 0 played)',
    );
  });
});
