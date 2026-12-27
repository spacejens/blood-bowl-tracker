import { defined } from '@blood-bowl-tracker/test-support';
import { describe, expect, it } from 'vitest';

import {
  ImportTpOfficialTeamsSchema,
  TpOfficialCharacteristicsSchema,
  TpOfficialPositionCharacteristicsSchema,
  TpOfficialPositionSchema,
  TpOfficialRaceSchema,
  TpOfficialSkillRefSchema,
  TpOfficialTeamsImportResultSchema,
  TpOfficialTeamsStageSchema,
  TpOfficialTeamsStageTimingSchema,
} from './tp-official-teams';

const characteristics = {
  move: 5,
  strength: 3,
  agility: 3,
  passing: 4,
  armour: 9,
};

const input = {
  rulesSet: 'BB2025',
  races: [
    {
      name: 'Orc',
      teamRaceCode: 'orc25',
      isOfficial: true,
      positions: [
        {
          name: 'Blitzer',
          isStarPlayer: false,
          tpPositionId: 77,
          characteristics,
          skills: [
            { skillMasterId: 41 },
            { skillMasterId: 307, attributeValue: '111', attributeType: 3 },
            { name: 'Brutal Charge' },
          ],
          keywordCodes: [4, 12],
          skillCategories: {
            primary: ['general'],
            secondary: ['agility', 'strength'],
          },
        },
      ],
    },
  ],
};

describe('ImportTpOfficialTeamsSchema', () => {
  it('accepts one rules set of parsed races, defaulting skillMasters to none', () => {
    const parsed = ImportTpOfficialTeamsSchema.parse(input);

    expect(parsed.races).toEqual(input.races);
    expect(parsed.skillMasters).toEqual([]);
  });

  it('accepts skill master names', () => {
    const parsed = ImportTpOfficialTeamsSchema.parse({
      ...input,
      skillMasters: [{ skillMasterId: 41, name: 'Block', isElite: true }],
    });

    expect(parsed.skillMasters).toEqual([
      { skillMasterId: 41, name: 'Block', isElite: true },
    ]);
  });

  it('rejects an empty rules set', () => {
    expect(
      ImportTpOfficialTeamsSchema.safeParse({ ...input, rulesSet: '' }).success,
    ).toBe(false);
  });

  it('accepts and drops an externalSystemName an older client still sends', () => {
    const parsed = ImportTpOfficialTeamsSchema.parse({
      ...input,
      externalSystemName: 'tourplay.net',
    });

    expect(parsed).not.toHaveProperty('externalSystemName');
  });

  it('rejects a skill reference with neither an id nor a name', () => {
    const race = defined(input.races[0]);
    const races = [
      {
        ...race,
        positions: [{ ...defined(race.positions[0]), skills: [{}] }],
      },
    ];
    expect(
      ImportTpOfficialTeamsSchema.safeParse({ ...input, races }).success,
    ).toBe(false);
  });
});

describe('TpOfficialTeamsImportResultSchema', () => {
  const one = { success: true, imported: 1, errors: [] };

  it('requires one result per stage plus the position characteristics', () => {
    const result = {
      races: one,
      positions: one,
      characteristics: one,
      keywords: one,
      startingSkills: one,
      skillCategories: one,
      positionCharacteristics: [
        { positionId: 9, rulesSetId: 20, ...characteristics },
      ],
    };
    expect(TpOfficialTeamsImportResultSchema.safeParse(result).success).toBe(
      true,
    );
    const { keywords: _keywords, ...missingStage } = result;
    expect(
      TpOfficialTeamsImportResultSchema.safeParse(missingStage).success,
    ).toBe(false);
  });

  const wholeResult = {
    races: one,
    positions: one,
    characteristics: one,
    keywords: one,
    startingSkills: one,
    skillCategories: one,
    positionCharacteristics: [],
  };

  it('accepts a result without timings', () => {
    const parsed = TpOfficialTeamsImportResultSchema.parse(wholeResult);

    expect(parsed.timings).toBeUndefined();
  });

  it('accepts and keeps stage timings in order', () => {
    const timings = [
      { stage: 'context', ms: 1.5 },
      { stage: 'positions', ms: 0 },
    ];

    expect(
      TpOfficialTeamsImportResultSchema.parse({ ...wholeResult, timings })
        .timings,
    ).toEqual(timings);
  });
});

describe('TpOfficialTeamsStageSchema', () => {
  it('accepts exactly the stages the import runs', () => {
    const stages = [
      'context',
      'races',
      'positions',
      'characteristics',
      'keywordCatalog',
      'keywords',
      'skillRefs',
      'startingSkills',
      'skillCategories',
    ];
    expect(TpOfficialTeamsStageSchema.options).toEqual(stages);
  });
});

describe('TpOfficialTeamsStageTimingSchema', () => {
  it('rejects an unknown stage', () => {
    expect(
      TpOfficialTeamsStageTimingSchema.safeParse({ stage: 'teams', ms: 1 })
        .success,
    ).toBe(false);
  });

  it('rejects a negative duration', () => {
    expect(
      TpOfficialTeamsStageTimingSchema.safeParse({ stage: 'races', ms: -1 })
        .success,
    ).toBe(false);
  });
});

describe('TpOfficialRaceSchema', () => {
  it('accepts one parsed official-list race', () => {
    expect(TpOfficialRaceSchema.parse(input.races[0])).toEqual(input.races[0]);
  });

  it('rejects an empty team race code', () => {
    expect(
      TpOfficialRaceSchema.safeParse({ ...input.races[0], teamRaceCode: '' })
        .success,
    ).toBe(false);
  });
});

describe('TpOfficialPositionSchema', () => {
  it('accepts a position without a TP position id', () => {
    const position = {
      name: 'Blitzer',
      isStarPlayer: false,
      characteristics,
      skills: [],
      keywordCodes: [],
      skillCategories: { primary: [], secondary: [] },
    };
    expect(TpOfficialPositionSchema.parse(position)).toEqual(position);
  });

  it('rejects a position without skillCategories', () => {
    expect(
      TpOfficialPositionSchema.safeParse({
        name: 'Blitzer',
        isStarPlayer: false,
        characteristics,
        skills: [],
        keywordCodes: [],
      }).success,
    ).toBe(false);
  });

  it('accepts a skill categories error and rejects an empty one', () => {
    const position = {
      name: 'Blitzer',
      isStarPlayer: false,
      characteristics,
      skills: [],
      keywordCodes: [],
      skillCategories: { primary: [], secondary: [] },
    };
    expect(
      TpOfficialPositionSchema.safeParse({
        ...position,
        skillCategoriesError: 'Human / Blitzer: both',
      }).success,
    ).toBe(true);
    expect(
      TpOfficialPositionSchema.safeParse({
        ...position,
        skillCategoriesError: '',
      }).success,
    ).toBe(false);
  });
});

describe('TpOfficialSkillRefSchema', () => {
  it('accepts an id reference with or without its attribute', () => {
    expect(TpOfficialSkillRefSchema.parse({ skillMasterId: 41 })).toEqual({
      skillMasterId: 41,
    });
    expect(
      TpOfficialSkillRefSchema.parse({
        skillMasterId: 307,
        attributeValue: '4+',
        attributeType: 0,
      }),
    ).toEqual({ skillMasterId: 307, attributeValue: '4+', attributeType: 0 });
  });

  it('accepts a name reference and rejects an empty name', () => {
    expect(TpOfficialSkillRefSchema.parse({ name: 'Brutal Charge' })).toEqual({
      name: 'Brutal Charge',
    });
    expect(TpOfficialSkillRefSchema.safeParse({ name: '' }).success).toBe(
      false,
    );
  });
});

describe('TpOfficialCharacteristicsSchema passing', () => {
  it('requires a numeric passing, never null', () => {
    expect(
      TpOfficialCharacteristicsSchema.safeParse({
        ...characteristics,
        passing: null,
      }).success,
    ).toBe(false);
    expect(
      TpOfficialCharacteristicsSchema.parse({ ...characteristics, passing: 0 })
        .passing,
    ).toBe(0);
  });
});

describe('TpOfficialPositionCharacteristicsSchema', () => {
  it('keeps the position and rules set ids and the characteristics', () => {
    const row = { positionId: 9, rulesSetId: 20, ...characteristics };
    expect(TpOfficialPositionCharacteristicsSchema.parse(row)).toEqual(row);
    for (const key of ['positionId', 'rulesSetId', 'passing']) {
      const partial = Object.fromEntries(
        Object.entries(row).filter(([name]) => name !== key),
      );
      expect(
        TpOfficialPositionCharacteristicsSchema.safeParse(partial).success,
      ).toBe(false);
    }
  });
});

describe('TpOfficialCharacteristicsSchema', () => {
  it('accepts five integer characteristics and rejects a fractional one', () => {
    expect(TpOfficialCharacteristicsSchema.parse(characteristics)).toEqual(
      characteristics,
    );
    expect(
      TpOfficialCharacteristicsSchema.safeParse({
        ...characteristics,
        move: 5.5,
      }).success,
    ).toBe(false);
  });
});
