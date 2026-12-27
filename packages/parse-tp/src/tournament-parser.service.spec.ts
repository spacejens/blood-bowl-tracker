import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { TournamentParserService } from './tournament-parser.service';

describe('TournamentParserService', () => {
  let service: TournamentParserService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [TournamentParserService],
    }).compile();
    service = moduleRef.get(TournamentParserService);
  });

  it('extracts id, name, ruleSet and phases from a valid tournament body', () => {
    const result = service.parse({
      id: 12345,
      name: 'tLoEGBBL Chaos Cup 8',
      ruleSet: 25,
      // Unrelated fields that must be ignored, not rejected:
      categories: [{ id: 1 }],
      scoringRules: { win: 3 },
    });
    expect(result).toEqual({
      id: 12345,
      name: 'tLoEGBBL Chaos Cup 8',
      ruleSet: 25,
      phases: [],
      categoryIds: [1],
    });
  });

  it("flattens every category's phases, in listed order, to their id, order and round name", () => {
    const result = service.parse({
      id: 18442,
      name: 'tLoEGBBL Säsong 30',
      ruleSet: 25,
      categories: [
        {
          id: 22308,
          phases: [
            { id: 31255, order: 1, type: 160, roundName: 'MATCHDAY' },
            { id: 34100, order: 2, type: 30, roundName: 'DAY' },
          ],
        },
        { id: 22309, phases: [{ id: 34101, order: 3, roundName: 'ROUND' }] },
      ],
    });
    expect(result.phases).toEqual([
      { id: 31255, order: 1, roundName: 'MATCHDAY' },
      { id: 34100, order: 2, roundName: 'DAY' },
      { id: 34101, order: 3, roundName: 'ROUND' },
    ]);
  });

  it('returns no phases when the tournament lists no categories', () => {
    expect(service.parse({ id: 1, name: 'X', ruleSet: 25 }).phases).toEqual([]);
  });

  it('throws naming the field when a phase has no order', () => {
    expect(() =>
      service.parse({
        id: 1,
        name: 'X',
        ruleSet: 25,
        categories: [{ phases: [{ id: 5 }] }],
      }),
    ).toThrow(/order/v);
  });

  it('throws naming the field when a phase has no round name', () => {
    expect(() =>
      service.parse({
        id: 1,
        name: 'X',
        ruleSet: 25,
        categories: [{ id: 2, phases: [{ id: 5, order: 1 }] }],
      }),
    ).toThrow(/roundName/v);
  });

  it('throws naming the field when id is missing', () => {
    expect(() => service.parse({ name: 'X', ruleSet: 25 })).toThrow(/id/v);
  });

  it('throws naming the field when id is not a number', () => {
    expect(() => service.parse({ id: 'nope', name: 'X', ruleSet: 25 })).toThrow(
      /id/v,
    );
  });

  it('throws naming the field when name is missing', () => {
    expect(() => service.parse({ id: 1, ruleSet: 25 })).toThrow(/name/v);
  });

  it('throws naming the field when name is not a string', () => {
    expect(() => service.parse({ id: 1, name: 42, ruleSet: 25 })).toThrow(
      /name/v,
    );
  });

  it('throws naming the field when ruleSet is missing', () => {
    expect(() => service.parse({ id: 1, name: 'X' })).toThrow(/ruleSet/v);
  });

  it('throws naming the field when ruleSet is not a number', () => {
    expect(() =>
      service.parse({ id: 1, name: 'X', ruleSet: 'twenty' }),
    ).toThrow(/ruleSet/v);
  });

  it('throws when the body is not an object', () => {
    expect(() => service.parse(null)).toThrow();
    expect(() => service.parse('not json')).toThrow();
  });

  it("lists every category's id, in listed order", () => {
    const result = service.parse({
      id: 18442,
      name: 'tLoEGBBL Säsong 30',
      ruleSet: 25,
      categories: [{ id: 22308 }, { id: 22309, phases: [] }],
    });
    expect(result.categoryIds).toEqual([22308, 22309]);
  });

  it('returns no category ids when the tournament lists no categories', () => {
    expect(
      service.parse({ id: 1, name: 'X', ruleSet: 25 }).categoryIds,
    ).toEqual([]);
  });

  it('throws naming the field when a category has no id', () => {
    expect(() =>
      service.parse({ id: 1, name: 'X', ruleSet: 25, categories: [{}] }),
    ).toThrow(/categories\.0\.id/v);
  });

  describe('playoff places', () => {
    const phase = (order: number, positionsSignificant?: number | null) => ({
      id: 31255 + order,
      order,
      roundName: 'MATCHDAY',
      positionsSignificant,
    });
    const placesOf = (...categoryPhases: ReturnType<typeof phase>[][]) =>
      service.parse({
        id: 18442,
        name: 'tLoEGBBL Säsong 30',
        ruleSet: 25,
        categories: categoryPhases.map((phases, id) => ({ id, phases })),
      }).playoffPlaces;

    it("is the main phase's number of significant positions", () => {
      expect(placesOf([phase(1, 6), phase(2, null), phase(3, null)])).toBe(6);
    });

    it('ignores what a later phase gives', () => {
      expect(placesOf([phase(2, 4), phase(1, 6)])).toBe(6);
      expect(placesOf([phase(1), phase(2, 4)])).toBeUndefined();
    });

    it.each([null, undefined])(
      'is absent when the main phase gives %s',
      (positionsSignificant) => {
        expect(placesOf([phase(1, positionsSignificant)])).toBeUndefined();
      },
    );

    it('is absent when the tournament has no main phase', () => {
      expect(placesOf()).toBeUndefined();
      expect(
        service.parse({ id: 1, name: 'X', ruleSet: 25 }),
      ).not.toHaveProperty('playoffPlaces');
      expect(placesOf([phase(2, 6)])).toBeUndefined();
    });

    it('is given when every category with a main phase agrees', () => {
      expect(placesOf([phase(1, 6)], [phase(1, 6)], [])).toBe(6);
    });

    it('is absent when categories disagree', () => {
      expect(placesOf([phase(1, 6)], [phase(1, 4)])).toBeUndefined();
      expect(placesOf([phase(1, 6)], [phase(1, null)])).toBeUndefined();
    });
  });
});
