import { AdvancementKindCandidatesService } from '@blood-bowl-tracker/game-rules';
import { AdvancementSpendRangeService } from '@blood-bowl-tracker/game-rules';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { AdvancementOrderDeductionService } from './advancement-order-deduction.service';
import type {
  ApplicableAdvancementCost,
  PlayerSkillEntry,
  RulesSetAdvancementInput,
} from './unspent-spp.types';

function costRow(
  advancementNumber: number,
  advancementKind: ApplicableAdvancementCost['advancementKind'],
  sppCost: number,
): ApplicableAdvancementCost {
  return { advancementNumber, advancementKind, skillId: null, sppCost };
}

/** Characteristic increases cost much more than skills, and more at later numbers. */
const COSTS: ApplicableAdvancementCost[] = [
  costRow(1, 'random_primary_skill', 3),
  costRow(1, 'random_characteristic', 18),
  costRow(2, 'random_primary_skill', 4),
  costRow(2, 'random_characteristic', 20),
  costRow(3, 'random_primary_skill', 6),
  costRow(3, 'random_characteristic', 24),
];

/** COSTS with the prices at numbers 2 and 3 swapped between kinds' rows. */
const SWAPPED: ApplicableAdvancementCost[] = [
  costRow(1, 'random_primary_skill', 3),
  costRow(1, 'random_characteristic', 18),
  costRow(2, 'random_primary_skill', 6),
  costRow(2, 'random_characteristic', 24),
  costRow(3, 'random_primary_skill', 4),
  costRow(3, 'random_characteristic', 20),
];

/** The same price at every number, as under fixed thresholds. */
const FLAT: ApplicableAdvancementCost[] = [1, 2, 3].flatMap((n) => [
  costRow(n, 'random_primary_skill', 10),
  costRow(n, 'random_characteristic', 10),
]);

function row(
  id: number,
  overrides: Partial<PlayerSkillEntry> = {},
): PlayerSkillEntry {
  return {
    id,
    skillId: 100 + id,
    source: 'random',
    isFreeExtra: false,
    advancementOrder: null,
    orderConfirmed: false,
    ...overrides,
  };
}

function increaseRow(id: number): PlayerSkillEntry {
  return row(id, { skillId: null, source: 'characteristic' });
}

function rulesSet(
  rows: PlayerSkillEntry[],
  costs: ApplicableAdvancementCost[],
): RulesSetAdvancementInput {
  return {
    rulesSetId: 1,
    pricingModel: 'kind_priced',
    costs,
    candidatesInput: {
      skills: rows,
      skillCategories: new Map(),
      positionAccess: new Map(),
      costs,
    },
  };
}

/** The stored paid advancement every case starts from: a skill confirmed at 1. */
const STORED = row(1, { advancementOrder: 1, orderConfirmed: true });

describe('AdvancementOrderDeductionService', () => {
  let service: AdvancementOrderDeductionService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [
        AdvancementOrderDeductionService,
        AdvancementKindCandidatesService,
        AdvancementSpendRangeService,
      ],
    }).compile();
    service = moduleRef.get(AdvancementOrderDeductionService);
  });

  const skillAndIncrease = [STORED, row(2), increaseRow(3)];

  it('returns the only assignment whose cost matches the spend', () => {
    const rulesSets = [rulesSet(skillAndIncrease, COSTS)];

    expect(
      service.deduce({
        rulesSets,
        newRowIds: [2, 3],
        firstNumber: 2,
        spent: 31,
      }),
    ).toEqual(
      new Map([
        [2, 2],
        [3, 3],
      ]),
    );
    expect(
      service.deduce({
        rulesSets,
        newRowIds: [2, 3],
        firstNumber: 2,
        spent: 29,
      }),
    ).toEqual(
      new Map([
        [3, 2],
        [2, 3],
      ]),
    );
  });

  it('returns the fallback order when order does not change cost', () => {
    const rulesSets = [rulesSet([STORED, row(2), row(3)], FLAT)];

    expect(
      service.deduce({
        rulesSets,
        newRowIds: [2, 3],
        firstNumber: 2,
        spent: 30,
      }),
    ).toEqual(
      new Map([
        [2, 2],
        [3, 3],
      ]),
    );
  });

  it('returns nothing when several orders fit at different costs', () => {
    const rulesSets = [
      rulesSet(skillAndIncrease, COSTS),
      rulesSet(skillAndIncrease, SWAPPED),
    ];

    expect(
      service.deduce({
        rulesSets,
        newRowIds: [2, 3],
        firstNumber: 2,
        spent: 31,
      }),
    ).toBeUndefined();
  });

  it('returns nothing when no order fits the spend', () => {
    const rulesSets = [rulesSet(skillAndIncrease, COSTS)];

    expect(
      service.deduce({
        rulesSets,
        newRowIds: [2, 3],
        firstNumber: 2,
        spent: 999,
      }),
    ).toBeUndefined();
  });

  it('returns nothing without a rules set', () => {
    expect(
      service.deduce({
        rulesSets: [],
        newRowIds: [2, 3],
        firstNumber: 2,
        spent: 31,
      }),
    ).toBeUndefined();
  });

  it('returns a lone new advancement at the first number when it fits', () => {
    const rulesSets = [rulesSet([STORED, row(2)], COSTS)];

    expect(
      service.deduce({ rulesSets, newRowIds: [2], firstNumber: 2, spent: 7 }),
    ).toEqual(new Map([[2, 2]]));
  });

  it('returns nothing for a lone new advancement the spend does not allow', () => {
    const rulesSets = [rulesSet([STORED, row(2)], COSTS)];

    expect(
      service.deduce({ rulesSets, newRowIds: [2], firstNumber: 2, spent: 23 }),
    ).toBeUndefined();
  });

  it('returns nothing without new advancements', () => {
    const rulesSets = [rulesSet([STORED], COSTS)];

    expect(
      service.deduce({ rulesSets, newRowIds: [], firstNumber: 2, spent: 3 }),
    ).toBeUndefined();
  });

  it('does not search more than six new advancements', () => {
    const ids = [2, 3, 4, 5, 6, 7, 8];
    // Every order would fit this flat table, so only the cap leaves it unanswered.
    const flatToEight = [1, 2, 3, 4, 5, 6, 7, 8].map((n) =>
      costRow(n, 'random_primary_skill', 10),
    );
    const rulesSets = [
      rulesSet([STORED, ...ids.map((id) => row(id))], flatToEight),
    ];

    expect(
      service.deduce({ rulesSets, newRowIds: ids, firstNumber: 2, spent: 80 }),
    ).toBeUndefined();
  });

  it('returns nothing when the fallback order is not among equal-cost fits', () => {
    // An increase costs 10 at 2 or 3 and 50 at 4, where the fallback puts it.
    const costs = [
      ...[1, 2, 3, 4].map((n) => costRow(n, 'random_primary_skill', 10)),
      costRow(2, 'random_characteristic', 10),
      costRow(3, 'random_characteristic', 10),
      costRow(4, 'random_characteristic', 50),
    ];
    const rulesSets = [
      rulesSet([STORED, row(2), row(3), increaseRow(4)], costs),
    ];

    expect(
      service.deduce({
        rulesSets,
        newRowIds: [2, 3, 4],
        firstNumber: 2,
        spent: 40,
      }),
    ).toBeUndefined();
  });

  describe('with a required relative order', () => {
    it('drops a fitting assignment that breaks the order', () => {
      const rulesSets = [rulesSet(skillAndIncrease, COSTS)];

      expect(
        service.deduce({
          rulesSets,
          newRowIds: [2, 3],
          orderedRowIds: [3, 2],
          firstNumber: 2,
          spent: 31,
        }),
      ).toBeUndefined();
      expect(
        service.deduce({
          rulesSets,
          newRowIds: [2, 3],
          orderedRowIds: [3, 2],
          firstNumber: 2,
          spent: 29,
        }),
      ).toEqual(
        new Map([
          [3, 2],
          [2, 3],
        ]),
      );
    });

    it('answers when it leaves one of several differently costed fits', () => {
      const rulesSets = [
        rulesSet(skillAndIncrease, COSTS),
        rulesSet(skillAndIncrease, SWAPPED),
      ];

      expect(
        service.deduce({
          rulesSets,
          newRowIds: [2, 3],
          orderedRowIds: [2, 3],
          firstNumber: 2,
          spent: 31,
        }),
      ).toEqual(
        new Map([
          [2, 2],
          [3, 3],
        ]),
      );
    });

    it('still places an increase outside the order anywhere', () => {
      // Skills cost 4/6/8 at 2/3/4, an increase 20/24/30: on top of the
      // stored 3, a spend of 39 puts the increase at 3 and the two skills at
      // 2 and 4 either way round, and the fallback order does not fit.
      const costs = [
        costRow(1, 'random_primary_skill', 3),
        costRow(2, 'random_primary_skill', 4),
        costRow(3, 'random_primary_skill', 6),
        costRow(4, 'random_primary_skill', 8),
        costRow(2, 'random_characteristic', 20),
        costRow(3, 'random_characteristic', 24),
        costRow(4, 'random_characteristic', 30),
      ];
      const rulesSets = [
        rulesSet([STORED, row(2), row(3), increaseRow(4)], costs),
      ];
      const input = {
        rulesSets,
        newRowIds: [3, 2, 4],
        firstNumber: 2,
        spent: 39,
      };

      expect(service.deduce(input)).toBeUndefined();
      expect(service.deduce({ ...input, orderedRowIds: [3, 2] })).toEqual(
        new Map([
          [3, 2],
          [4, 3],
          [2, 4],
        ]),
      );
    });

    it('ignores an ordered id that is not a new row', () => {
      const rulesSets = [rulesSet(skillAndIncrease, COSTS)];

      expect(
        service.deduce({
          rulesSets,
          newRowIds: [2, 3],
          orderedRowIds: [2, 99, 3],
          firstNumber: 2,
          spent: 31,
        }),
      ).toEqual(
        new Map([
          [2, 2],
          [3, 3],
        ]),
      );
    });

    it('changes nothing when it names a single row', () => {
      const rulesSets = [rulesSet([STORED, row(2), row(3)], FLAT)];

      expect(
        service.deduce({
          rulesSets,
          newRowIds: [2, 3],
          orderedRowIds: [3],
          firstNumber: 2,
          spent: 30,
        }),
      ).toEqual(
        new Map([
          [2, 2],
          [3, 3],
        ]),
      );
    });
  });

  it('searches exactly six new advancements', () => {
    const ids = [2, 3, 4, 5, 6, 7];
    const flatToSeven = [1, 2, 3, 4, 5, 6, 7].map((n) =>
      costRow(n, 'random_primary_skill', 10),
    );
    const rulesSets = [
      rulesSet([STORED, ...ids.map((id) => row(id))], flatToSeven),
    ];

    expect(
      service.deduce({ rulesSets, newRowIds: ids, firstNumber: 2, spent: 70 }),
    ).toEqual(new Map(ids.map((id) => [id, id])));
  });
});
