import type {
  CompetitionGroupSummary,
  LeagueAndDates,
  LeagueSummary,
} from '@blood-bowl-tracker/game-data-queries';
import {
  CompetitionGroupsQueriesService,
  CompetitionsQueriesService,
  ErasQueriesService,
  LeaguesQueriesService,
} from '@blood-bowl-tracker/game-data-queries';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { ComponentTextService } from './component-text.service';
import { ScopeOptionLinesService } from './scope-option-lines.service';
import { DateRangeFormatterService } from './shared/date-range-formatter.service';
import { NumberFormatterService } from './shared/number-formatter.service';

const DATED: LeagueAndDates = {
  leagueName: 'Old World League',
  startDate: '2025-03-01',
  endDate: '2025-06-15',
};

const GROUP: CompetitionGroupSummary = {
  leagueName: 'Old World League',
  competitionCount: 12,
  startDate: '2019-02-01',
  endDate: '2026-05-01',
};

const LEAGUE: LeagueSummary = {
  eraCount: 3,
  competitionCount: 40,
  startDate: '2019-01-01',
  endDate: '2026-12-31',
};

describe('ScopeOptionLinesService', () => {
  let service: ScopeOptionLinesService;
  let competitions: MockProxy<CompetitionsQueriesService>;
  let competitionGroups: MockProxy<CompetitionGroupsQueriesService>;
  let eras: MockProxy<ErasQueriesService>;
  let leagues: MockProxy<LeaguesQueriesService>;

  beforeEach(async () => {
    competitions = mock<CompetitionsQueriesService>();
    competitionGroups = mock<CompetitionGroupsQueriesService>();
    eras = mock<ErasQueriesService>();
    leagues = mock<LeaguesQueriesService>();
    const moduleRef = await Test.createTestingModule({
      providers: [
        ScopeOptionLinesService,
        ComponentTextService,
        DateRangeFormatterService,
        NumberFormatterService,
        { provide: CompetitionsQueriesService, useValue: competitions },
        {
          provide: CompetitionGroupsQueriesService,
          useValue: competitionGroups,
        },
        { provide: ErasQueriesService, useValue: eras },
        { provide: LeaguesQueriesService, useValue: leagues },
      ],
    }).compile();
    service = moduleRef.get(ScopeOptionLinesService);
  });

  it.each<[string, Partial<LeagueAndDates>, string]>([
    ['both dates', {}, 'Old World League, 2025-03-01 – 2025-06-15'],
    [
      'no end date',
      { endDate: null },
      'Old World League, 2025-03-01 – present',
    ],
    ['a single day', { endDate: '2025-03-01' }, 'Old World League, 2025-03-01'],
    [
      'no start date',
      { startDate: null, endDate: null },
      'Old World League, not started',
    ],
    [
      'a padded league name',
      { leagueName: ' OWL ' },
      'OWL, 2025-03-01 – 2025-06-15',
    ],
    ['a blank league name', { leagueName: ' ' }, '2025-03-01 – 2025-06-15'],
  ])('describes a competition with %s', async (_case, overrides, expected) => {
    competitions.getLeagueAndDatesByIds.mockResolvedValue(
      new Map([[1, { ...DATED, ...overrides }]]),
    );

    expect(await service.competitionLines([1])).toEqual(
      new Map([[1, expected]]),
    );
    expect(competitions.getLeagueAndDatesByIds).toHaveBeenCalledWith([1]);
  });

  it('describes an era by league and dates', async () => {
    eras.getLeagueAndDatesByIds.mockResolvedValue(
      new Map([
        [1, DATED],
        [2, { ...DATED, startDate: '2019-01-01', endDate: null }],
      ]),
    );

    expect(await service.eraLines([1, 2])).toEqual(
      new Map([
        [1, 'Old World League, 2025-03-01 – 2025-06-15'],
        [2, 'Old World League, 2019-01-01 – present'],
      ]),
    );
    expect(eras.getLeagueAndDatesByIds).toHaveBeenCalledWith([1, 2]);
  });

  it.each<[string, Partial<CompetitionGroupSummary>, string]>([
    ['several years', {}, 'Old World League, 12 competitions, 2019–2026'],
    [
      'an ongoing competition',
      { endDate: null },
      'Old World League, 12 competitions, 2019–present',
    ],
    [
      'one competition in a single year',
      { competitionCount: 1, endDate: '2019-05-01' },
      'Old World League, 1 competition, 2019',
    ],
    [
      'no started competition',
      { competitionCount: 2, startDate: null, endDate: null },
      'Old World League, 2 competitions',
    ],
    [
      'no competitions',
      { competitionCount: 0, startDate: null, endDate: null },
      'Old World League, 0 competitions',
    ],
    ['a blank league name', { leagueName: ' ' }, '12 competitions, 2019–2026'],
  ])('describes a group with %s', async (_case, overrides, expected) => {
    competitionGroups.getSummariesByIds.mockResolvedValue(
      new Map([[1, { ...GROUP, ...overrides }]]),
    );

    expect(await service.competitionGroupLines([1])).toEqual(
      new Map([[1, expected]]),
    );
    expect(competitionGroups.getSummariesByIds).toHaveBeenCalledWith([1]);
  });

  it.each<[string, Partial<LeagueSummary>, string]>([
    ['several years', {}, '2019–2026, 3 eras, 40 competitions'],
    [
      'an ongoing era',
      { endDate: null },
      '2019–present, 3 eras, 40 competitions',
    ],
    [
      'one era and competition in a single year',
      { eraCount: 1, competitionCount: 1, endDate: '2019-12-31' },
      '2019, 1 era, 1 competition',
    ],
    [
      'no eras',
      { eraCount: 0, competitionCount: 0, startDate: null, endDate: null },
      '0 eras, 0 competitions',
    ],
  ])('describes a league with %s', async (_case, overrides, expected) => {
    leagues.getSummariesByIds.mockResolvedValue(
      new Map([[1, { ...LEAGUE, ...overrides }]]),
    );

    expect(await service.leagueLines([1])).toEqual(new Map([[1, expected]]));
    expect(leagues.getSummariesByIds).toHaveBeenCalledWith([1]);
  });

  it('cuts only the league name of a dated line that is too long', async () => {
    // The rest of the line, ', 2025-03-01 – 2025-06-15', is 25 characters.
    competitions.getLeagueAndDatesByIds.mockResolvedValue(
      new Map([
        [1, { ...DATED, leagueName: 'x'.repeat(75) }],
        [2, { ...DATED, leagueName: 'x'.repeat(76) }],
      ]),
    );

    expect(await service.competitionLines([1, 2])).toEqual(
      new Map([
        [1, `${'x'.repeat(75)}, 2025-03-01 – 2025-06-15`],
        [2, `${'x'.repeat(74)}…, 2025-03-01 – 2025-06-15`],
      ]),
    );
  });

  it('cuts only the league name of a group line that is too long', async () => {
    // The rest of the line, ', 12 competitions, 2019–2026', is 28 characters.
    competitionGroups.getSummariesByIds.mockResolvedValue(
      new Map([[1, { ...GROUP, leagueName: 'x'.repeat(73) }]]),
    );

    expect(await service.competitionGroupLines([1])).toEqual(
      new Map([[1, `${'x'.repeat(71)}…, 12 competitions, 2019–2026`]]),
    );
  });
});
