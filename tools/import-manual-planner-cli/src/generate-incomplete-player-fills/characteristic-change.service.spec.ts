import { CharacteristicDirectionService } from '@blood-bowl-tracker/game-rules';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { CharacteristicChangeService } from './characteristic-change.service';
import type {
  CharacteristicFormatsByKey,
  CharacteristicKey,
  CharacteristicLineByKey,
  ReductionCounts,
} from './fill-plan.types';

const LINE: CharacteristicLineByKey = { ma: 6, st: 3, ag: 3, pa: 4, av: 9 };
const TARGET: CharacteristicFormatsByKey = {
  ma: 'bare',
  st: 'bare',
  ag: 'plus',
  pa: 'plus_zero_legal',
  av: 'plus',
};
const BARE_LINE: CharacteristicLineByKey = {
  ma: 6,
  st: 3,
  ag: 3,
  pa: null,
  av: 8,
};
const BARE: CharacteristicFormatsByKey = {
  ma: 'bare',
  st: 'bare',
  ag: 'bare',
  pa: 'absent',
  av: 'bare',
};
const NONE: ReductionCounts = { ma: 0, st: 0, ag: 0, pa: 0, av: 0 };

describe('CharacteristicChangeService', () => {
  let service: CharacteristicChangeService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [CharacteristicChangeService, CharacteristicDirectionService],
    }).compile();
    service = moduleRef.get(CharacteristicChangeService);
  });

  describe('improve', () => {
    it.each<[CharacteristicKey, CharacteristicLineByKey]>([
      ['ma', { ...LINE, ma: 7 }],
      ['st', { ...LINE, st: 4 }],
      ['av', { ...LINE, av: 10 }],
    ])('raises %s by one', (characteristic, expected) => {
      expect(
        service.improve({ line: LINE, formats: TARGET, characteristic }),
      ).toEqual(expected);
    });

    it('lowers a target-number AG by one', () => {
      expect(
        service.improve({ line: LINE, formats: TARGET, characteristic: 'ag' }),
      ).toEqual({ ...LINE, ag: 2 });
    });

    it('lowers a target-number PA by one', () => {
      expect(
        service.improve({ line: LINE, formats: TARGET, characteristic: 'pa' }),
      ).toEqual({ ...LINE, pa: 3 });
    });

    it('raises a bare AG by one', () => {
      expect(
        service.improve({
          line: BARE_LINE,
          formats: BARE,
          characteristic: 'ag',
        }),
      ).toEqual({ ...BARE_LINE, ag: 4 });
    });

    it('cannot improve a target number past 1+', () => {
      expect(
        service.improve({
          line: { ...LINE, ag: 1 },
          formats: TARGET,
          characteristic: 'ag',
        }),
      ).toBeUndefined();
    });

    it('cannot improve a structural zero PA', () => {
      expect(
        service.improve({
          line: { ...LINE, pa: 0 },
          formats: TARGET,
          characteristic: 'pa',
        }),
      ).toBeUndefined();
    });

    it('cannot improve PA under a rules set without Passing', () => {
      expect(
        service.improve({
          line: BARE_LINE,
          formats: BARE,
          characteristic: 'pa',
        }),
      ).toBeUndefined();
    });

    it('cannot improve a characteristic whose format is absent even when a value is stored', () => {
      expect(
        service.improve({
          line: LINE,
          formats: { ...TARGET, pa: 'absent' },
          characteristic: 'pa',
        }),
      ).toBeUndefined();
    });

    it('leaves the given line untouched', () => {
      const line = { ...LINE };
      service.improve({ line, formats: TARGET, characteristic: 'ma' });

      expect(line).toEqual(LINE);
    });
  });

  describe('reduce', () => {
    it.each<[CharacteristicKey, number]>([
      ['ma', 2],
      ['st', 2],
    ])(
      'lowers a %s of 2 to 1, since a bare characteristic only stops at 1',
      (key, start) => {
        expect(
          service.reduce({
            line: { ...LINE, [key]: start },
            formats: TARGET,
            reductions: { ...NONE, [key]: 1 },
          }),
        ).toEqual({ ...LINE, [key]: 1 });
      },
    );

    it('returns the line unchanged without reductions', () => {
      expect(
        service.reduce({ line: LINE, formats: TARGET, reductions: NONE }),
      ).toEqual(LINE);
    });

    it('lowers MA, ST and AV by one each', () => {
      expect(
        service.reduce({
          line: LINE,
          formats: TARGET,
          reductions: { ...NONE, ma: 1, st: 1, av: 1 },
        }),
      ).toEqual({ ...LINE, ma: 5, st: 2, av: 8 });
    });

    it('raises a target-number AG and PA by one each', () => {
      expect(
        service.reduce({
          line: LINE,
          formats: TARGET,
          reductions: { ...NONE, ag: 1, pa: 1 },
        }),
      ).toEqual({ ...LINE, ag: 4, pa: 5 });
    });

    it('lowers a bare AG by one', () => {
      expect(
        service.reduce({
          line: BARE_LINE,
          formats: BARE,
          reductions: { ...NONE, ag: 1 },
        }),
      ).toEqual({ ...BARE_LINE, ag: 2 });
    });

    it('applies at most two reductions to one characteristic', () => {
      expect(
        service.reduce({
          line: LINE,
          formats: TARGET,
          reductions: { ...NONE, ma: 3 },
        }),
      ).toEqual({ ...LINE, ma: 4 });
    });

    it('stops MA at 1', () => {
      expect(
        service.reduce({
          line: { ...LINE, ma: 2 },
          formats: TARGET,
          reductions: { ...NONE, ma: 2 },
        }),
      ).toEqual({ ...LINE, ma: 1 });
    });

    it('stops a target-number AG at 6+', () => {
      expect(
        service.reduce({
          line: { ...LINE, ag: 5 },
          formats: TARGET,
          reductions: { ...NONE, ag: 2 },
        }),
      ).toEqual({ ...LINE, ag: 6 });
    });

    it('stops a target-number AV at 3+', () => {
      expect(
        service.reduce({
          line: { ...LINE, av: 4 },
          formats: TARGET,
          reductions: { ...NONE, av: 2 },
        }),
      ).toEqual({ ...LINE, av: 3 });
    });

    it('stops a bare AV at 1', () => {
      expect(
        service.reduce({
          line: { ...BARE_LINE, av: 2 },
          formats: BARE,
          reductions: { ...NONE, av: 2 },
        }),
      ).toEqual({ ...BARE_LINE, av: 1 });
    });

    it('leaves a structural zero PA alone', () => {
      expect(
        service.reduce({
          line: { ...LINE, pa: 0 },
          formats: TARGET,
          reductions: { ...NONE, pa: 1 },
        }),
      ).toEqual({ ...LINE, pa: 0 });
    });

    it('leaves an absent PA alone', () => {
      expect(
        service.reduce({
          line: BARE_LINE,
          formats: BARE,
          reductions: { ...NONE, pa: 1 },
        }),
      ).toEqual(BARE_LINE);
    });

    it('leaves a non-null value in absent format alone', () => {
      expect(
        service.reduce({
          line: { ...BARE_LINE, pa: 3 },
          formats: BARE,
          reductions: { ...NONE, pa: 1 },
        }),
      ).toEqual({ ...BARE_LINE, pa: 3 });
    });

    it('stops a bare AG at 1', () => {
      expect(
        service.reduce({
          line: { ...BARE_LINE, ag: 1 },
          formats: BARE,
          reductions: { ...NONE, ag: 2 },
        }),
      ).toEqual({ ...BARE_LINE, ag: 1 });
    });

    it('stops a bare PA at 1', () => {
      expect(
        service.reduce({
          line: { ...BARE_LINE, pa: 1 },
          formats: { ...BARE, pa: 'bare' },
          reductions: { ...NONE, pa: 2 },
        }),
      ).toEqual({ ...BARE_LINE, pa: 1 });
    });
  });

  describe('worsen', () => {
    it.each<[CharacteristicKey, CharacteristicLineByKey]>([
      ['ma', { ...LINE, ma: 5 }],
      ['st', { ...LINE, st: 2 }],
      ['av', { ...LINE, av: 8 }],
      ['ag', { ...LINE, ag: 4 }],
      ['pa', { ...LINE, pa: 5 }],
    ])('worsens %s by one', (characteristic, expected) => {
      expect(
        service.worsen({
          line: LINE,
          formats: TARGET,
          characteristic,
          worsened: 0,
        }),
      ).toEqual(expected);
    });

    it('lowers a bare AG by one', () => {
      expect(
        service.worsen({
          line: BARE_LINE,
          formats: BARE,
          characteristic: 'ag',
          worsened: 0,
        }),
      ).toEqual({ ...BARE_LINE, ag: 2 });
    });

    it('worsens a second time', () => {
      expect(
        service.worsen({
          line: LINE,
          formats: TARGET,
          characteristic: 'ma',
          worsened: 1,
        }),
      ).toEqual({ ...LINE, ma: 5 });
    });

    it('leaves a characteristic already worsened twice', () => {
      expect(
        service.worsen({
          line: LINE,
          formats: TARGET,
          characteristic: 'ma',
          worsened: 2,
        }),
      ).toEqual(LINE);
    });

    it.each<[string, CharacteristicLineByKey, CharacteristicKey]>([
      ['MA 1', { ...LINE, ma: 1 }, 'ma'],
      ['target-number AV 3+', { ...LINE, av: 3 }, 'av'],
      ['target-number AG 6+', { ...LINE, ag: 6 }, 'ag'],
      ['a structural zero PA', { ...LINE, pa: 0 }, 'pa'],
    ])('leaves %s at its floor', (_name, line, characteristic) => {
      expect(
        service.worsen({ line, formats: TARGET, characteristic, worsened: 0 }),
      ).toEqual(line);
    });

    it('leaves PA under a rules set without Passing', () => {
      expect(
        service.worsen({
          line: BARE_LINE,
          formats: BARE,
          characteristic: 'pa',
          worsened: 0,
        }),
      ).toEqual(BARE_LINE);
    });

    it('leaves the given line untouched', () => {
      const line = { ...LINE };
      service.worsen({
        line,
        formats: TARGET,
        characteristic: 'ma',
        worsened: 0,
      });

      expect(line).toEqual(LINE);
    });
  });
});
