import { FillCharacteristicNamesService } from '@blood-bowl-tracker/manual-batch';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { FillRowShapesService } from './fill-row-shapes.service';

describe('FillRowShapesService', () => {
  let service: FillRowShapesService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      // FillCharacteristicNamesService is pure and dependency-free: passed real.
      providers: [FillRowShapesService, FillCharacteristicNamesService],
    }).compile();
    service = moduleRef.get(FillRowShapesService);
  });

  it('keys a characteristic line by abbreviation', () => {
    expect(
      service.line({
        move: 6,
        strength: 3,
        agility: 3,
        passing: null,
        armour: 9,
      }),
    ).toEqual({ ma: 6, st: 3, ag: 3, pa: null, av: 9 });
  });

  it('keys the characteristic formats by abbreviation', () => {
    expect(
      service.formats({
        moveFormat: 'bare',
        strengthFormat: 'bare',
        agilityFormat: 'plus',
        passingFormat: 'plus_zero_legal',
        armourFormat: 'plus',
      }),
    ).toEqual({
      ma: 'bare',
      st: 'bare',
      ag: 'plus',
      pa: 'plus_zero_legal',
      av: 'plus',
    });
  });

  it('hands on a match time as it is', () => {
    const time = new Date('2024-03-01T19:00:00+00:00');

    expect(service.matchTime(time)).toBe(time);
  });

  it('refuses a missing time', () => {
    expect(() => service.matchTime(null)).toThrow(
      new Error('A match time the query guarantees is missing'),
    );
  });
});
