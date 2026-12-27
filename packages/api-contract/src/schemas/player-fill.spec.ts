import { describe, expect, it } from 'vitest';

import {
  FillIncompletePlayerResultSchema,
  FillIncompletePlayerSchema,
  RecordLastingReductionsResultSchema,
  RecordLastingReductionsSchema,
} from './player-fill';

const fill = {
  playerId: 9,
  status: 'active',
  characteristics: { move: 6, strength: 3, agility: 3, passing: 4, armour: 9 },
  sppTotal: 8,
  unspentSpp: 2,
  startingSkills: [{ skillId: 70, attributeValue: null }],
  advancements: [
    {
      kind: 'skill',
      skillId: 71,
      attributeValue: null,
      source: 'chosen',
      isFreeExtra: false,
    },
    { kind: 'characteristic', characteristic: 'AG' },
  ],
};

describe('FillIncompletePlayerSchema', () => {
  it('accepts an optional journeyman flag', () => {
    const result = FillIncompletePlayerSchema.safeParse({
      ...fill,
      journeyman: true,
    });
    expect(result.success).toBe(true);
    expect(result.data?.journeyman).toBe(true);
    expect(FillIncompletePlayerSchema.parse(fill).journeyman).toBeUndefined();
  });

  it('rejects a journeyman flag that is not a boolean', () => {
    expect(
      FillIncompletePlayerSchema.safeParse({ ...fill, journeyman: 'yes' })
        .success,
    ).toBe(false);
  });

  it('accepts a complete fill', () => {
    expect(FillIncompletePlayerSchema.safeParse(fill).success).toBe(true);
  });

  it('accepts a null passing for a rules set without Passing, and a zero one', () => {
    for (const passing of [null, 0]) {
      const result = FillIncompletePlayerSchema.safeParse({
        ...fill,
        characteristics: { ...fill.characteristics, passing },
      });
      expect(result.success).toBe(true);
    }
  });

  it('rejects a zero MA, ST, AG or AV, which would leave the player incomplete', () => {
    for (const key of ['move', 'strength', 'agility', 'armour']) {
      const result = FillIncompletePlayerSchema.safeParse({
        ...fill,
        characteristics: { ...fill.characteristics, [key]: 0 },
      });
      expect(result.success).toBe(false);
    }
  });

  it('rejects negative SPP figures', () => {
    expect(
      FillIncompletePlayerSchema.safeParse({ ...fill, sppTotal: -1 }).success,
    ).toBe(false);
    expect(
      FillIncompletePlayerSchema.safeParse({ ...fill, unspentSpp: -1 }).success,
    ).toBe(false);
  });

  it('requires every field', () => {
    for (const key of Object.keys(fill)) {
      const partial = Object.fromEntries(
        Object.entries(fill).filter(([name]) => name !== key),
      );
      expect(FillIncompletePlayerSchema.safeParse(partial).success).toBe(false);
    }
  });

  it('rejects a starting source on an advancement', () => {
    const result = FillIncompletePlayerSchema.safeParse({
      ...fill,
      advancements: [
        {
          kind: 'skill',
          skillId: 71,
          attributeValue: null,
          source: 'starting',
          isFreeExtra: false,
        },
      ],
    });
    expect(result.success).toBe(false);
  });
});

describe('FillIncompletePlayerSchema starting skills and advancements', () => {
  it('requires skillId and attributeValue on a starting skill and keeps the variant', () => {
    const withVariant = {
      ...fill,
      startingSkills: [{ skillId: 70, attributeValue: '4+' }],
    };
    expect(
      FillIncompletePlayerSchema.parse(withVariant).startingSkills,
    ).toEqual([{ skillId: 70, attributeValue: '4+' }]);
    expect(
      FillIncompletePlayerSchema.safeParse({
        ...fill,
        startingSkills: [{ attributeValue: null }],
      }).success,
    ).toBe(false);
    expect(
      FillIncompletePlayerSchema.safeParse({
        ...fill,
        startingSkills: [{ skillId: 70 }],
      }).success,
    ).toBe(false);
  });

  it('rejects an empty variant on a starting skill', () => {
    expect(
      FillIncompletePlayerSchema.safeParse({
        ...fill,
        startingSkills: [{ skillId: 70, attributeValue: '' }],
      }).success,
    ).toBe(false);
  });

  it('keeps a multi-character variant on a gained skill and rejects an empty one', () => {
    const advancement = (attributeValue: string | null) => ({
      kind: 'skill',
      skillId: 71,
      attributeValue,
      source: 'chosen',
      isFreeExtra: false,
    });
    expect(
      FillIncompletePlayerSchema.parse({
        ...fill,
        advancements: [advancement('4+')],
      }).advancements,
    ).toEqual([advancement('4+')]);
    expect(
      FillIncompletePlayerSchema.safeParse({
        ...fill,
        advancements: [advancement('')],
      }).success,
    ).toBe(false);
  });
});

describe('FillIncompletePlayerResultSchema', () => {
  it('accepts a filled outcome', () => {
    expect(
      FillIncompletePlayerResultSchema.parse({
        playerId: 9,
        outcome: 'filled',
      }).outcome,
    ).toBe('filled');
  });

  it('reports whether the player was filled or left unchanged', () => {
    expect(
      FillIncompletePlayerResultSchema.safeParse({
        playerId: 9,
        outcome: 'unchanged',
      }).success,
    ).toBe(true);
    expect(
      FillIncompletePlayerResultSchema.safeParse({
        playerId: 9,
        outcome: 'skipped',
      }).success,
    ).toBe(false);
  });
});

describe('RecordLastingReductionsSchema', () => {
  it('takes one player id', () => {
    expect(
      RecordLastingReductionsSchema.safeParse({ playerId: 9 }).success,
    ).toBe(true);
    expect(
      RecordLastingReductionsSchema.safeParse({ playerId: '9' }).success,
    ).toBe(false);
    expect(RecordLastingReductionsSchema.safeParse({}).success).toBe(false);
  });
});

describe('RecordLastingReductionsResultSchema', () => {
  it('reports whether the reductions were recorded or left unchanged', () => {
    for (const outcome of ['recorded', 'unchanged']) {
      expect(
        RecordLastingReductionsResultSchema.safeParse({ playerId: 9, outcome })
          .success,
      ).toBe(true);
    }
    expect(
      RecordLastingReductionsResultSchema.safeParse({
        playerId: 9,
        outcome: 'filled',
      }).success,
    ).toBe(false);
  });
});
