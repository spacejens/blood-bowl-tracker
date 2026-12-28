import type {
  CompetitionType,
  MatchCategory,
} from '@blood-bowl-tracker/domain-enums';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { DecidingMatchesService } from './deciding-matches.service';

interface Case {
  name: string;
  type: CompetitionType;
  playoffPlaces: number | null;
  played: MatchCategory[];
  expected: boolean;
}

describe('DecidingMatchesService', () => {
  let service: DecidingMatchesService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [DecidingMatchesService],
    }).compile();
    service = moduleRef.get(DecidingMatchesService);
  });

  it.each<Case>([
    {
      name: 'four-place season with final and bronze',
      type: 'season',
      playoffPlaces: 4,
      played: ['season_final', 'season_bronze'],
      expected: true,
    },
    {
      name: 'four-place season with only its final stored',
      type: 'season',
      playoffPlaces: 4,
      played: ['normal', 'season_final'],
      expected: false,
    },
    {
      name: 'four-place season missing its bronze after a semifinal',
      type: 'season',
      playoffPlaces: 4,
      played: ['season_semi_final', 'season_final'],
      expected: false,
    },
    {
      name: 'two-place season with its final',
      type: 'season',
      playoffPlaces: 2,
      played: ['normal', 'season_final'],
      expected: true,
    },
    {
      name: 'two-place season with no final',
      type: 'season',
      playoffPlaces: 2,
      played: ['normal'],
      expected: false,
    },
    {
      name: 'season of unknown places with only its final',
      type: 'season',
      playoffPlaces: null,
      played: ['season_final'],
      expected: false,
    },
    {
      name: 'season of unknown places with final and bronze',
      type: 'season',
      playoffPlaces: null,
      played: ['season_final', 'season_bronze'],
      expected: true,
    },
    {
      name: 'season with a bronze but no final',
      type: 'season',
      playoffPlaces: 4,
      played: ['season_bronze'],
      expected: false,
    },
    {
      name: 'cup with a final',
      type: 'cup',
      playoffPlaces: null,
      played: ['cup_final'],
      expected: true,
    },
    {
      name: 'cup with no final',
      type: 'cup',
      playoffPlaces: null,
      played: ['normal'],
      expected: false,
    },
  ])('$name', ({ type, playoffPlaces, played, expected }) => {
    expect(service.allPlayed({ type, playoffPlaces }, new Set(played))).toBe(
      expected,
    );
  });
});
