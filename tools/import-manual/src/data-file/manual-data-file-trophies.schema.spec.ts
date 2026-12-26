import { defined } from '@blood-bowl-tracker/test-support';
import { describe, expect, it } from 'vitest';

import { ManualDataFileSchema } from './manual-data-file.schema';

const entry = {
  name: 'Gudarnas Förkämpe',
  recipientKind: 'player',
  awardRuleKind: 'manual',
  awardProcedure: 'Rolled by hand.',
  externalIds: [{ system: 'tloeg.bbleague.se', id: 'Gudarnas Förkämpe' }],
};

describe('ManualDataFileSchema trophies grantsSkill', () => {
  it('accepts a trophy stated as granting a skill', () => {
    expect(
      ManualDataFileSchema.parse({
        trophies: [{ ...entry, grantsSkill: true }],
      }).trophies[0]?.grantsSkill,
    ).toBe(true);
  });

  it('leaves an omitted grant undefined rather than defaulting it', () => {
    const parsed = ManualDataFileSchema.parse({ trophies: [entry] });

    expect(defined(parsed.trophies[0]).grantsSkill).toBeUndefined();
  });

  it('rejects a grant that is not a boolean', () => {
    expect(
      ManualDataFileSchema.safeParse({
        trophies: [{ ...entry, grantsSkill: 'yes' }],
      }).success,
    ).toBe(false);
  });
});

describe('ManualDataFileSchema trophies sortOrder', () => {
  it('accepts a stated integer sort order', () => {
    expect(
      ManualDataFileSchema.parse({
        trophies: [{ ...entry, sortOrder: 320 }],
      }).trophies[0]?.sortOrder,
    ).toBe(320);
  });

  it('leaves an omitted sort order undefined rather than defaulting it', () => {
    const parsed = ManualDataFileSchema.parse({ trophies: [entry] });

    expect(defined(parsed.trophies[0]).sortOrder).toBeUndefined();
  });

  it('rejects a sort order that is not an integer', () => {
    for (const sortOrder of ['10', 1.5, null]) {
      expect(
        ManualDataFileSchema.safeParse({
          trophies: [{ ...entry, sortOrder }],
        }).success,
      ).toBe(false);
    }
  });
});
