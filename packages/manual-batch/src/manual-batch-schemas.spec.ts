import { describe, expect, it } from 'vitest';

import {
  ExternalRefSchema,
  IncompletePlayerFillEntrySchema,
  LastingInjuryRepairEntrySchema,
  PositionRulesSetSkillRefSchema,
} from './manual-batch-schemas';

const validFill = {
  player: { system: 'tourplay.net', id: 'id:123' },
  status: 'active',
  characteristics: { ma: 6, st: 3, ag: 3, pa: 4, av: 8 },
  sppTotal: 10,
  unspentSpp: 4,
  startingSkills: [{ system: 'Name', id: 'Block' }],
  advancements: [{ skill: { system: 'Name', id: 'Dodge' }, source: 'chosen' }],
};

describe('manual batch schemas', () => {
  it.each([
    ['pa: 0', { pa: 0 }, true],
    ['pa: null', { pa: null }, false],
    ['pa: -1', { pa: -1 }, false],
    ['st: 0', { st: 0 }, false],
    ['ag: 0', { ag: 0 }, false],
    ['av: 0', { av: 0 }, false],
    ['a fractional ma', { ma: 6.5 }, false],
    ['a contract name', { move: 6 }, false],
  ])('judges a fill entry with %s', (_name, change, accepted) => {
    expect(
      IncompletePlayerFillEntrySchema.safeParse({
        ...validFill,
        characteristics: { ...validFill.characteristics, ...change },
      }).success,
    ).toBe(accepted);
  });

  it('accepts a valid fill entry', () => {
    expect(IncompletePlayerFillEntrySchema.safeParse(validFill).success).toBe(
      true,
    );
  });

  it('accepts a fill entry with pa left out', () => {
    const { pa: _pa, ...characteristics } = validFill.characteristics;

    expect(
      IncompletePlayerFillEntrySchema.safeParse({
        ...validFill,
        characteristics,
      }).success,
    ).toBe(true);
  });

  it('rejects a fill entry with ma: 0', () => {
    expect(
      IncompletePlayerFillEntrySchema.safeParse({
        ...validFill,
        characteristics: { ...validFill.characteristics, ma: 0 },
      }).success,
    ).toBe(false);
  });

  it('rejects a repair entry with an extra key', () => {
    expect(
      LastingInjuryRepairEntrySchema.safeParse({
        player: validFill.player,
        extra: 1,
      }).success,
    ).toBe(false);
  });

  it('accepts a repair entry with only a player', () => {
    expect(
      LastingInjuryRepairEntrySchema.safeParse({ player: validFill.player })
        .success,
    ).toBe(true);
  });

  it('rejects an external ref with an empty id', () => {
    expect(
      ExternalRefSchema.safeParse({ system: 'Name', id: '' }).success,
    ).toBe(false);
  });

  it('accepts a skill ref with and without an attribute value', () => {
    expect(
      PositionRulesSetSkillRefSchema.safeParse({ system: 'Name', id: 'Loner' })
        .success,
    ).toBe(true);
    expect(
      PositionRulesSetSkillRefSchema.safeParse({
        skill: { system: 'Name', id: 'Loner' },
        attributeValue: '4+',
      }).success,
    ).toBe(true);
  });

  it('rejects a wrapped skill ref with an empty attribute value', () => {
    expect(
      PositionRulesSetSkillRefSchema.safeParse({
        skill: { system: 'Name', id: 'Loner' },
        attributeValue: '',
      }).success,
    ).toBe(false);
  });

  it('keeps the skill and attribute value of a wrapped skill ref', () => {
    const wrapped = {
      skill: { system: 'Name', id: 'Loner' },
      attributeValue: '4+',
    };

    expect(PositionRulesSetSkillRefSchema.parse(wrapped)).toEqual(wrapped);
  });

  it('accepts any non-empty attribute value on a skill advancement, not just one character', () => {
    expect(
      IncompletePlayerFillEntrySchema.safeParse({
        ...validFill,
        advancements: [
          {
            skill: { system: 'Name', id: 'Mighty Blow' },
            attributeValue: '+1',
          },
        ],
      }).success,
    ).toBe(true);
  });

  it('accepts a characteristic advancement', () => {
    expect(
      IncompletePlayerFillEntrySchema.safeParse({
        ...validFill,
        advancements: [{ characteristic: 'MA' }],
      }).success,
    ).toBe(true);
  });

  it('rejects a fill entry for a player outside TP', () => {
    expect(
      IncompletePlayerFillEntrySchema.safeParse({
        ...validFill,
        player: { system: 'Name', id: 'id:123' },
      }).success,
    ).toBe(false);
  });

  it('accepts a fill entry marked as a journeyman', () => {
    expect(
      IncompletePlayerFillEntrySchema.safeParse({
        ...validFill,
        journeyman: true,
      }).success,
    ).toBe(true);
  });

  it('rejects a fill entry with journeyman: false', () => {
    expect(
      IncompletePlayerFillEntrySchema.safeParse({
        ...validFill,
        journeyman: false,
      }).success,
    ).toBe(false);
  });

  it('rejects a repair entry for a player outside TP', () => {
    expect(
      LastingInjuryRepairEntrySchema.safeParse({
        player: { system: 'Name', id: 'id:123' },
      }).success,
    ).toBe(false);
  });
});
