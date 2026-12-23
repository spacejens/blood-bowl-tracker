import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import type { TpFileKind } from './tp-file-name.service';
import { TpFileNameService } from './tp-file-name.service';

describe('TpFileNameService', () => {
  let service: TpFileNameService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [TpFileNameService],
    }).compile();
    service = moduleRef.get(TpFileNameService);
  });

  it.each<[string, TpFileKind]>([
    ['match_123.json', { kind: 'match', matchId: '123' }],
    ['rosters_45.json', { kind: 'rosters', rosterId: '45' }],
    [
      'rosters_masters?ruleSet=20.json',
      { kind: 'rosters-masters', ruleSetId: '20' },
    ],
    [
      'tournament_-ogretoberfest-12--.json',
      { kind: 'tournament', slug: '-ogretoberfest-12--', subpage: undefined },
    ],
    [
      'tournament_-ogretoberfest-12--_coach-stats.json',
      {
        kind: 'tournament',
        slug: '-ogretoberfest-12--',
        subpage: 'coach-stats',
      },
    ],
    [
      'tournament_x_clasifications?type=COACH.json',
      { kind: 'tournament', slug: 'x', subpage: 'clasifications?type=COACH' },
    ],
    [
      'awards_-ogretoberfest-12--_awards.json',
      { kind: 'awards', slug: '-ogretoberfest-12--' },
    ],
    [
      'inscriptions_-ogretoberfest-12--_inscriptions.json',
      { kind: 'inscriptions', slug: '-ogretoberfest-12--' },
    ],
    ['match_abc.json', { kind: 'other' }],
    ['rosters_45.json.bak', { kind: 'other' }],
    ['notes.txt', { kind: 'other' }],
    ['old_match_123.json', { kind: 'other' }],
    ['match_123.json.bak', { kind: 'other' }],
    ['old_rosters_45.json', { kind: 'other' }],
    ['old_rosters_masters?ruleSet=20.json', { kind: 'other' }],
    ['rosters_masters?ruleSet=20.json.bak', { kind: 'other' }],
    ['old_tournament_x.json', { kind: 'other' }],
    ['tournament_x.json.bak', { kind: 'other' }],
    ['old_awards_x_awards.json', { kind: 'other' }],
    ['awards_x_awards.json.bak', { kind: 'other' }],
    ['old_inscriptions_x_inscriptions.json', { kind: 'other' }],
    ['inscriptions_x_inscriptions.json.bak', { kind: 'other' }],
  ])('classifies %s', (filename, expected) => {
    expect(service.classify(filename)).toEqual(expected);
  });

  it('classifies a UUID match file', () => {
    expect(
      service.classify('match_400a295c-6de6-4f14-bea8-422dfd85cf4e.json'),
    ).toEqual({
      kind: 'match',
      matchId: '400a295c-6de6-4f14-bea8-422dfd85cf4e',
    });
  });

  it('classifies a UUID roster file', () => {
    expect(
      service.classify('rosters_bdc37d92-e867-4968-b3aa-ced1ff984414.json'),
    ).toEqual({
      kind: 'rosters',
      rosterId: 'bdc37d92-e867-4968-b3aa-ced1ff984414',
    });
  });

  it('classifies a paged, per-category inscriptions file', () => {
    expect(
      service.classify(
        'inscriptions_ogretoberfest-14_category_26674_inscriptions?page=0&pageSize=75.json',
      ),
    ).toEqual({ kind: 'inscriptions', slug: 'ogretoberfest-14' });
  });

  it.each([
    ['an upper-case UUID', 'match_400A295C-6DE6-4F14-BEA8-422DFD85CF4E.json'],
    ['a malformed id', 'rosters_abc.json'],
  ])('does not read %s as a match or roster', (_label, name) => {
    expect(service.classify(name)).toEqual({ kind: 'other' });
  });

  it('never reads rosters_masters as a roster', () => {
    expect(service.classify('rosters_masters?ruleSet=25.json').kind).toBe(
      'rosters-masters',
    );
  });
});
