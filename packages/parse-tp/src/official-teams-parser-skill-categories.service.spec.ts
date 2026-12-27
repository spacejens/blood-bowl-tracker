import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { OfficialTeamsParserService } from './official-teams-parser.service';
import { TpSkillCategoryMaskDecoderService } from './tp-skill-category-mask-decoder.service';
import { TpSkillRefMapperService } from './tp-skill-ref-mapper.service';

const CHARACTERISTICS = { ma: 6, st: 3, ag: 3, pa: 4, av: 9, skills: [] };

/** A minimal one-roster response; masks are verbatim BB2020 Human values. */
function response(
  lineUps: Record<string, unknown>[],
  star?: Record<string, unknown>,
) {
  return {
    rosterMasters: [
      {
        name: 'Human',
        teamRace: 'Human',
        teamRosterType: 0,
        teamSpecialRules: 16,
        selectableTeamSpecialRules: 0,
        lineUpMasters: lineUps.map((lineUp, index) => ({
          id: 285 + index,
          position: index === 0 ? 'Human Lineman' : `Position ${index}`,
          ...CHARACTERISTICS,
          ...lineUp,
        })),
      },
    ],
    starplayerMasters:
      star === undefined
        ? []
        : [
            {
              id: 9,
              position: 'Griff Oberwald',
              availableTeamSpecialRules: 16,
              ...CHARACTERISTICS,
              ...star,
            },
          ],
  };
}

describe('OfficialTeamsParserService skill categories', () => {
  let parser: OfficialTeamsParserService;

  beforeEach(async () => {
    // The decoder and the mapper are pure, dependency-free links of the
    // parser's chain, so they are passed real (CLAUDE.md, "pure chain").
    const moduleRef = await Test.createTestingModule({
      providers: [
        OfficialTeamsParserService,
        TpSkillCategoryMaskDecoderService,
        TpSkillRefMapperService,
      ],
    }).compile();
    parser = moduleRef.get(OfficialTeamsParserService);
  });

  it('decodes skillNormal as primary and skillDouble as secondary', () => {
    const race = defined(
      parser.parse(response([{ skillNormal: 2, skillDouble: 17 }]))[0],
    );

    const position = defined(race.positions[0]);
    expect(position.skillCategories).toEqual({
      primary: ['general'],
      secondary: ['agility', 'strength'],
    });
    expect(position.skillCategoriesError).toBeUndefined();
  });

  it('treats absent masks on a star player as no categories', () => {
    const race = defined(
      parser.parse(response([{ skillNormal: 2, skillDouble: 17 }], {}))[0],
    );

    const position = defined(race.positions[1]);
    expect(position).toMatchObject({
      isStarPlayer: true,
      skillCategories: { primary: [], secondary: [] },
    });
    expect(position.skillCategoriesError).toBeUndefined();
  });

  it.each(['skillNormal', 'skillDouble'])(
    'rejects a regular position missing %s, naming the roster, position and field',
    (field) => {
      const masks = Object.fromEntries(
        Object.entries({ skillNormal: 2, skillDouble: 17 }).filter(
          ([name]) => name !== field,
        ),
      );

      expect(() => parser.parse(response([masks]))).toThrow(
        `Invalid TP official teams JSON: Human / Human Lineman ${field}: missing`,
      );
    },
  );

  it.each(['skillNormal', 'skillDouble'])(
    'rejects a regular position whose %s is null',
    (field) => {
      expect(() =>
        parser.parse(
          response([{ skillNormal: 2, skillDouble: 17, [field]: null }]),
        ),
      ).toThrow(
        `Invalid TP official teams JSON: Human / Human Lineman ${field}: missing`,
      );
    },
  );

  it('keeps a zero primary mask with a non-zero secondary one', () => {
    const race = defined(
      parser.parse(response([{ skillNormal: 0, skillDouble: 1 }]))[0],
    );

    expect(race.positions[0]?.skillCategories).toEqual({
      primary: [],
      secondary: ['agility'],
    });
  });

  it('keeps the decoder error as the cause of a rejected mask', () => {
    let thrown: unknown;
    try {
      parser.parse(response([{ skillNormal: 2 | 32, skillDouble: 0 }]));
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toBeInstanceOf(Error);
    expect((thrown as Error).cause).toBeInstanceOf(Error);
    expect(((thrown as Error).cause as Error).message).toContain(
      'sets unknown bit(s) 32',
    );
  });

  it('rejects an unknown bit, naming the roster, position and field', () => {
    expect(() =>
      parser.parse(response([{ skillNormal: 2 | 32, skillDouble: 0 }])),
    ).toThrow(
      'Invalid TP official teams JSON: Human / Human Lineman skillNormal: TP skill category mask 34 sets unknown bit(s) 32',
    );
  });

  it('rejects an unknown bit on skillDouble too', () => {
    expect(() =>
      parser.parse(response([{ skillNormal: 2, skillDouble: 64 }])),
    ).toThrow(/Human Lineman skillDouble: .*unknown bit\(s\) 64/v);
  });

  it('flags only a position whose category is both primary and secondary', () => {
    const race = defined(
      parser.parse(
        response([
          { skillNormal: 3, skillDouble: 2 | 16 },
          { skillNormal: 2, skillDouble: 1 },
        ]),
      )[0],
    );

    const firstPosition = defined(race.positions[0]);
    expect(firstPosition.skillCategories).toEqual({
      primary: [],
      secondary: [],
    });
    expect(firstPosition.skillCategoriesError).toBe(
      'Human / Human Lineman: skill category general is listed as both primary and secondary',
    );
    const secondPosition = defined(race.positions[1]);
    expect(secondPosition.skillCategories).toEqual({
      primary: ['general'],
      secondary: ['agility'],
    });
    expect(secondPosition.skillCategoriesError).toBeUndefined();
  });

  it('names every category listed as both primary and secondary', () => {
    const race = defined(
      parser.parse(response([{ skillNormal: 1 | 2, skillDouble: 1 | 2 }]))[0],
    );

    expect(race.positions[0]?.skillCategoriesError).toBe(
      'Human / Human Lineman: skill categories agility, general are listed as both primary and secondary',
    );
  });
});
