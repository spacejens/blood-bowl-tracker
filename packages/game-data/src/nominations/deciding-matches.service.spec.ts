import type { MatchCategory } from '@blood-bowl-tracker/domain-enums';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { DecidingMatchesService } from './deciding-matches.service';

const played = (category: MatchCategory) => ({ category, played: true });
const planned = (category: MatchCategory) => ({ category, played: false });

describe('DecidingMatchesService', () => {
  let service: DecidingMatchesService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [DecidingMatchesService],
    }).compile();
    service = moduleRef.get(DecidingMatchesService);
  });

  it.each([
    {
      name: 'season with final and bronze',
      type: 'season',
      matches: [played('season_final'), played('season_bronze')],
      expected: true,
    },
    {
      name: 'season missing its bronze after semifinals',
      type: 'season',
      matches: [played('season_semi_final'), played('season_final')],
      expected: false,
    },
    {
      name: 'season with a planned semifinal only',
      type: 'season',
      matches: [planned('season_semi_final'), played('season_final')],
      expected: false,
    },
    {
      name: 'season with a planned bronze',
      type: 'season',
      matches: [played('season_final'), planned('season_bronze')],
      expected: false,
    },
    {
      name: 'season with a planned final',
      type: 'season',
      matches: [planned('season_final'), played('season_bronze')],
      expected: false,
    },
    {
      name: 'two-place season with only a final',
      type: 'season',
      matches: [played('normal'), played('season_final')],
      expected: true,
    },
    {
      name: 'season with no final',
      type: 'season',
      matches: [played('normal')],
      expected: false,
    },
    {
      name: 'cup with a final',
      type: 'cup',
      matches: [played('cup_final')],
      expected: true,
    },
    {
      name: 'cup with a planned final',
      type: 'cup',
      matches: [planned('cup_final')],
      expected: false,
    },
    {
      name: 'cup with no final',
      type: 'cup',
      matches: [played('normal')],
      expected: false,
    },
  ] as const)('$name', ({ type, matches, expected }) => {
    expect(service.allPlayed(type, matches)).toBe(expected);
  });
});
