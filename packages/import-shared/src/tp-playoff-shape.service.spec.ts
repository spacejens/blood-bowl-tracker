import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { TpPlayoffShapeService } from './tp-playoff-shape.service';

describe('TpPlayoffShapeService', () => {
  let service: TpPlayoffShapeService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [TpPlayoffShapeService],
    }).compile();
    service = moduleRef.get(TpPlayoffShapeService);
  });

  it.each([
    {
      places: 6,
      stages: ['qualifier', 'semiFinal', 'finalAndBronze'],
      matches: 6,
    },
    { places: 4, stages: ['semiFinal', 'finalAndBronze'], matches: 4 },
    { places: 2, stages: ['finalOnly'], matches: 1 },
  ])(
    'gives $places places their stages and $matches matches',
    ({ places, stages, matches }) => {
      expect(service.stages(places)).toEqual(stages);
      expect(service.matchCount(places)).toBe(matches);
    },
  );

  it.each([0, 3, 8])('knows no shape for %i places', (places) => {
    expect(service.stages(places)).toBeUndefined();
    expect(service.matchCount(places)).toBeUndefined();
  });

  it('lists the numbers of places with a known shape, ascending', () => {
    expect(service.knownPlaces()).toEqual([2, 4, 6]);
  });

  it('gives every stage two matches but a final with no bronze match', () => {
    expect(service.matchesInStage('qualifier')).toBe(2);
    expect(service.matchesInStage('semiFinal')).toBe(2);
    expect(service.matchesInStage('finalAndBronze')).toBe(2);
    expect(service.matchesInStage('finalOnly')).toBe(1);
  });
});
