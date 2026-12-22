import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { TpMatchNameService } from './tp-match-name.service';

describe('TpMatchNameService', () => {
  let service: TpMatchNameService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [TpMatchNameService],
    }).compile();
    service = moduleRef.get(TpMatchNameService);
  });

  it.each([
    ['ROUND', 3, 'Round 3'],
    ['DAY', 2, 'Day 2'],
    ['MATCHDAY', 10, 'Matchday 10'],
  ])('names %s %i "%s"', (roundName, round, expected) => {
    expect(service.matchName({ roundName, round })).toBe(expected);
  });
});
