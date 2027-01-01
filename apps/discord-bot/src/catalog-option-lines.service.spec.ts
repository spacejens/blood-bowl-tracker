import type { TrophySummary } from '@blood-bowl-tracker/game-data-queries';
import {
  PositionsQueriesService,
  RacesQueriesService,
  TrophiesQueriesService,
} from '@blood-bowl-tracker/game-data-queries';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { CatalogOptionLinesService } from './catalog-option-lines.service';
import { NumberFormatterService } from './shared/number-formatter.service';

const MVP: TrophySummary = {
  scopeName: 'Major League',
  recipientKind: 'player',
  description: 'Voted by all coaches.',
};

describe('CatalogOptionLinesService', () => {
  let service: CatalogOptionLinesService;
  let races: MockProxy<RacesQueriesService>;
  let positions: MockProxy<PositionsQueriesService>;
  let trophies: MockProxy<TrophiesQueriesService>;

  beforeEach(async () => {
    races = mock<RacesQueriesService>();
    positions = mock<PositionsQueriesService>();
    trophies = mock<TrophiesQueriesService>();
    const moduleRef = await Test.createTestingModule({
      providers: [
        CatalogOptionLinesService,
        NumberFormatterService,
        { provide: RacesQueriesService, useValue: races },
        { provide: PositionsQueriesService, useValue: positions },
        { provide: TrophiesQueriesService, useValue: trophies },
      ],
    }).compile();
    service = moduleRef.get(CatalogOptionLinesService);
  });

  it('describes races by their number of teams', async () => {
    races.getTeamCountsByIds.mockResolvedValue(
      new Map([
        [1, 14],
        [2, 1],
        [3, 0],
        [4, 1234],
      ]),
    );

    expect(await service.raceLines([1, 2, 3, 4, 5])).toEqual(
      new Map([
        [1, '14 teams'],
        [2, '1 team'],
        [3, 'No teams'],
        [4, '1,234 teams'],
      ]),
    );
    expect(races.getTeamCountsByIds).toHaveBeenCalledWith([1, 2, 3, 4, 5]);
  });

  it('describes positions by their races, leaving out blank names', async () => {
    positions.getRaceNamesByIds.mockResolvedValue(
      new Map([
        [1, ['Dwarf']],
        [2, ['Dwarf', ' ', ' Human ']],
        [3, [' ']],
      ]),
    );

    // Position 4 has no race, so the query does not return it.
    expect(await service.positionLines([1, 2, 3, 4])).toEqual(
      new Map([
        [1, 'Dwarf'],
        [2, 'Dwarf, Human'],
      ]),
    );
    expect(positions.getRaceNamesByIds).toHaveBeenCalledWith([1, 2, 3, 4]);
  });

  it.each<[string, Partial<TrophySummary>, string]>([
    [
      'everything known',
      {},
      'Major League, player trophy: Voted by all coaches.',
    ],
    [
      'a team recipient',
      { recipientKind: 'team' },
      'Major League, team trophy: Voted by all coaches.',
    ],
    ['no description', { description: null }, 'Major League, player trophy'],
    [
      'a blank description',
      { description: ' ' },
      'Major League, player trophy',
    ],
    [
      'padded texts',
      { scopeName: ' Major League ', description: ' Voted. ' },
      'Major League, player trophy: Voted.',
    ],
    [
      'a blank scope name',
      { scopeName: ' ' },
      'Player trophy: Voted by all coaches.',
    ],
    [
      'a blank scope name and no description',
      { scopeName: '', recipientKind: 'team', description: null },
      'Team trophy',
    ],
    [
      'a long description, left for the option builder to cut',
      { description: 'x'.repeat(146) },
      `Major League, player trophy: ${'x'.repeat(146)}`,
    ],
  ])('describes a trophy with %s', async (_case, overrides, expected) => {
    trophies.getSummariesByIds.mockResolvedValue(
      new Map([[1, { ...MVP, ...overrides }]]),
    );

    expect(await service.trophyLines([1, 2])).toEqual(new Map([[1, expected]]));
    expect(trophies.getSummariesByIds).toHaveBeenCalledWith([1, 2]);
  });
});
