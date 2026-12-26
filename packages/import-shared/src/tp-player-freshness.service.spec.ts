import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import type { TpPlayerSppReading } from './tp-player-freshness.service';
import { TpPlayerFreshnessService } from './tp-player-freshness.service';

describe('TpPlayerFreshnessService', () => {
  let service: TpPlayerFreshnessService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [TpPlayerFreshnessService],
    }).compile();
    service = moduleRef.get(TpPlayerFreshnessService);
  });

  it.each<{
    name: string;
    candidate: TpPlayerSppReading;
    known: TpPlayerSppReading | undefined;
    expected: boolean;
  }>([
    {
      name: 'nothing is known',
      candidate: { sppTotal: 0, unspentSpp: undefined },
      known: undefined,
      expected: true,
    },
    {
      name: 'its total is higher, whatever its unspent figure',
      candidate: { sppTotal: 13, unspentSpp: 9 },
      known: { sppTotal: 12, unspentSpp: 1 },
      expected: true,
    },
    {
      name: 'its total is lower, whatever its unspent figure',
      candidate: { sppTotal: 11, unspentSpp: 0 },
      known: { sppTotal: 12, unspentSpp: 5 },
      expected: false,
    },
    {
      name: 'totals tie and its unspent figure is lower',
      candidate: { sppTotal: 12, unspentSpp: 2 },
      known: { sppTotal: 12, unspentSpp: 5 },
      expected: true,
    },
    {
      name: 'totals tie and its unspent figure is higher',
      candidate: { sppTotal: 12, unspentSpp: 5 },
      known: { sppTotal: 12, unspentSpp: 2 },
      expected: false,
    },
    {
      name: 'both tie',
      candidate: { sppTotal: 12, unspentSpp: 2 },
      known: { sppTotal: 12, unspentSpp: 2 },
      expected: true,
    },
    {
      name: 'totals tie and only the known one has an unspent figure',
      candidate: { sppTotal: 12, unspentSpp: undefined },
      known: { sppTotal: 12, unspentSpp: 0 },
      expected: true,
    },
    {
      name: 'totals tie and only the candidate has an unspent figure',
      candidate: { sppTotal: 12, unspentSpp: 5 },
      known: { sppTotal: 12, unspentSpp: undefined },
      expected: true,
    },
  ])('when $name', ({ candidate, known, expected }) => {
    expect(service.isFresher(candidate, known)).toBe(expected);
  });

  it('takes the highest of each career counter from either side', () => {
    const a = {
      touchdown: 5,
      completion: 1,
      interception: 3,
      mvp_award: 0,
      casualty: 2,
    };
    const b = {
      touchdown: 2,
      completion: 9,
      interception: 3,
      mvp_award: 4,
      casualty: 1,
    };
    const highest = {
      touchdown: 5,
      completion: 9,
      interception: 3,
      mvp_award: 4,
      casualty: 2,
    };

    expect(service.highestCareerCounts(a, b)).toEqual(highest);
    expect(service.highestCareerCounts(b, a)).toEqual(highest);
  });

  it('leaves the counts it was given untouched', () => {
    const a = {
      touchdown: 1,
      completion: 1,
      interception: 1,
      mvp_award: 1,
      casualty: 1,
    };
    const b = { ...a, touchdown: 7 };

    service.highestCareerCounts(a, b);

    expect(a.touchdown).toBe(1);
  });
});
