import type {
  AdvancementKind,
  SkillCategory,
} from '@blood-bowl-tracker/domain-enums';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import type {
  AdvancementHistory,
  ApplicableCost,
  StoredIncrease,
  StoredPlayerSkill,
  UnknownRangeReason,
} from './advancement-cost-model.types';
import { AdvancementCostRangeService } from './advancement-cost-range.service';

function cost(
  advancementNumber: number,
  advancementKind: AdvancementKind,
  sppCost: number,
): ApplicableCost {
  return {
    advancementNumber,
    advancementKind,
    skillId: null,
    sppCost,
    leagueId: null,
  };
}

function series(kind: AdvancementKind, costs: number[]): ApplicableCost[] {
  return costs.map((sppCost, index) => cost(index + 1, kind, sppCost));
}

const CRP = series('table_roll', [6, 10, 15, 20, 25, 100]);
const BB2020 = [
  ...series('random_primary_skill', [3, 4, 6, 8, 10, 15]),
  ...series('chosen_primary_skill', [6, 8, 12, 16, 20, 30]),
  ...series('random_secondary_skill', [6, 8, 12, 16, 20, 30]),
  ...series('chosen_secondary_skill', [12, 14, 18, 22, 26, 40]),
  ...series('random_characteristic', [18, 20, 24, 28, 32, 50]),
];
const FAN_FAVOURITE_ID = 99;
const FAN_FAVOURITE: ApplicableCost = {
  ...cost(7, 'granted_skill', 125),
  skillId: FAN_FAVOURITE_ID,
  leagueId: 5,
};

/** Default ids per name, unique across the names these specs use. */
const SKILL_IDS: Readonly<Record<string, number>> = {
  Block: 1,
  Dodge: 2,
  Guard: 3,
};

function skill(
  skillName: string,
  source: StoredPlayerSkill['source'],
  skillId = defined(SKILL_IDS[skillName]),
): StoredPlayerSkill {
  return {
    skillId,
    skillName,
    source,
    advancementOrder: source === 'starting' ? null : 1,
    orderConfirmed: false,
    isFreeExtra: false,
    category: undefined,
    attributeValue: null,
    isElite: false,
  };
}

function increase(
  characteristic: StoredIncrease['characteristic'],
  advancementOrder: number | null = null,
): StoredIncrease {
  return { characteristic, advancementOrder, orderConfirmed: false };
}

function inCategory(
  stored: StoredPlayerSkill,
  category: SkillCategory,
): StoredPlayerSkill {
  return { ...stored, category };
}

function history(overrides: Partial<AdvancementHistory>): AdvancementHistory {
  return {
    playerId: 42,
    sppTotal: 40,
    storedUnspentSpp: null,
    isStarPlayer: false,
    rulesSet: { id: 1, name: 'CRP' },
    skills: [],
    primaryCategories: new Set<SkillCategory>(),
    secondaryCategories: new Set<SkillCategory>(),
    increases: [],
    costs: CRP,
    ...overrides,
  };
}

describe('AdvancementCostRangeService', () => {
  let service: AdvancementCostRangeService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [AdvancementCostRangeService],
    }).compile();
    service = moduleRef.get(AdvancementCostRangeService);
  });

  it('keeps the very stored skill or increase each row prices', () => {
    const block = skill('Block', 'starting');
    const guard = skill('Guard', 'advancement');
    const ag = increase('AG');

    const model = service.model(
      history({ skills: [block, guard], increases: [ag] }),
    );

    expect(model.rows.map((row) => row.label)).toEqual([
      'Block',
      'Guard',
      '+AG',
    ]);
    expect(model.rows[0]?.skill).toBe(block);
    expect(model.rows[1]?.skill).toBe(guard);
    expect(model.rows[2]?.increase).toBe(ag);
    expect(defined(model.rows[0]).increase).toBeUndefined();
    expect(defined(model.rows[2]).skill).toBeUndefined();
  });

  it('prices fixed-threshold advancements exactly, skills then increases', () => {
    const model = service.model(
      history({
        skills: [skill('Block', 'advancement'), skill('Dodge', 'advancement')],
        increases: [increase('MA')],
      }),
    );

    expect(model.fixedThresholds).toBe(true);
    expect(model.rows.map((row) => [row.label, row.advancementNumber])).toEqual(
      [
        ['Block', 1],
        ['Dodge', 2],
        ['+MA', 3],
      ],
    );
    expect(model.rows[2]?.candidates).toEqual([
      { advancementKind: 'table_roll', sppCost: 15 },
    ]);
    expect(model.range).toEqual({
      spentMin: 31,
      spentMax: 31,
      unspentMin: 9,
      unspentMax: 9,
    });
    expect(model.unknownReason).toBeUndefined();
  });

  it('narrows a kind-priced row to random or chosen by stored source', () => {
    const model = service.model(
      history({
        rulesSet: { id: 2, name: 'BB2020' },
        costs: BB2020,
        sppTotal: 30,
        skills: [skill('Guard', 'random'), skill('Block', 'chosen')],
      }),
    );

    expect(model.fixedThresholds).toBe(false);
    expect(model.rows[0]?.candidates).toEqual([
      { advancementKind: 'random_primary_skill', sppCost: 3 },
      { advancementKind: 'random_secondary_skill', sppCost: 6 },
    ]);
    expect(model.rows[1]?.candidates).toEqual([
      { advancementKind: 'chosen_primary_skill', sppCost: 8 },
      { advancementKind: 'chosen_secondary_skill', sppCost: 14 },
    ]);
    // Any order, any kind: #1 is 3..12 and #2 is 4..14 over the union.
    expect(model.range).toEqual({
      spentMin: 7,
      spentMax: 26,
      unspentMin: 4,
      unspentMax: 23,
    });
  });

  it('does not price a chosen skill as a characteristic roll', () => {
    const model = service.model(
      history({
        rulesSet: { id: 2, name: 'BB2020' },
        costs: BB2020,
        sppTotal: 30,
        skills: [skill('Block', 'chosen')],
      }),
    );

    expect(model.rows[0]?.candidates).toEqual([
      { advancementKind: 'chosen_primary_skill', sppCost: 6 },
      { advancementKind: 'chosen_secondary_skill', sppCost: 12 },
    ]);
    expect(model.range).toEqual({
      spentMin: 6,
      spentMax: 12,
      unspentMin: 18,
      unspentMax: 24,
    });
  });

  it('never prices a random skill as a characteristic roll', () => {
    const model = service.model(
      history({
        rulesSet: { id: 2, name: 'BB2020' },
        costs: BB2020,
        sppTotal: 30,
        skills: [skill('Guard', 'random')],
      }),
    );

    expect(model.range).toEqual({
      spentMin: 3,
      spentMax: 6,
      unspentMin: 24,
      unspentMax: 27,
    });
  });

  it('prices a chosen skill as a table roll under fixed thresholds', () => {
    const model = service.model(
      history({ skills: [skill('Block', 'chosen')] }),
    );

    expect(model.rows[0]?.candidates).toEqual([
      { advancementKind: 'table_roll', sppCost: 6 },
    ]);
    expect(model.range?.spentMax).toBe(6);
  });

  it('models the whole total as unspent with no paid advancements', () => {
    const model = service.model(
      history({ skills: [skill('Block', 'starting')] }),
    );

    expect(model.range).toEqual({
      spentMin: 0,
      spentMax: 0,
      unspentMin: 40,
      unspentMax: 40,
    });
  });

  it('does not treat a set with only a league granted_skill row as fixed thresholds', () => {
    const model = service.model(history({ costs: [FAN_FAVOURITE] }));

    expect(model.fixedThresholds).toBe(false);
    expect(model.range).toEqual({
      spentMin: 0,
      spentMax: 0,
      unspentMin: 40,
      unspentMax: 40,
    });
  });

  it('offers every skill kind for an ambiguous gained skill', () => {
    const model = service.model(
      history({
        rulesSet: { id: 2, name: 'BB2020' },
        costs: BB2020,
        skills: [skill('Guard', 'advancement')],
      }),
    );

    expect(model.rows[0]?.candidates.map((c) => c.advancementKind)).toEqual([
      'random_primary_skill',
      'chosen_primary_skill',
      'random_secondary_skill',
      'chosen_secondary_skill',
    ]);
  });

  describe('narrowing by the position skill categories', () => {
    const BB2020_SET = { id: 2, name: 'BB2020' };

    function kinds(
      overrides: Partial<AdvancementHistory>,
      gained: StoredPlayerSkill,
    ): AdvancementKind[] {
      const model = service.model(
        history({
          rulesSet: BB2020_SET,
          costs: BB2020,
          skills: [gained],
          ...overrides,
        }),
      );
      return defined(model.rows[0]).candidates.map((c) => c.advancementKind);
    }

    it.each<[StoredPlayerSkill['source'], AdvancementKind[]]>([
      ['random', ['random_primary_skill']],
      ['chosen', ['chosen_primary_skill']],
      ['advancement', ['random_primary_skill', 'chosen_primary_skill']],
    ])(
      'prices a %s skill of a primary category as primary only',
      (source, expected) => {
        expect(
          kinds(
            { primaryCategories: new Set(['general']) },
            inCategory(skill('Guard', source), 'general'),
          ),
        ).toEqual(expected);
      },
    );

    it.each<[StoredPlayerSkill['source'], AdvancementKind[]]>([
      ['random', ['random_secondary_skill']],
      ['chosen', ['chosen_secondary_skill']],
      ['advancement', ['random_secondary_skill', 'chosen_secondary_skill']],
    ])(
      'prices a %s skill of a secondary category as secondary only',
      (source, expected) => {
        expect(
          kinds(
            {
              primaryCategories: new Set(['general']),
              secondaryCategories: new Set(['strength']),
            },
            inCategory(skill('Guard', source), 'strength'),
          ),
        ).toEqual(expected);
      },
    );

    it('offers both kinds for a category the position has neither way', () => {
      expect(
        kinds(
          {
            primaryCategories: new Set(['general']),
            secondaryCategories: new Set(['strength']),
          },
          inCategory(skill('Guard', 'random'), 'agility'),
        ),
      ).toEqual(['random_primary_skill', 'random_secondary_skill']);
    });

    it('offers both kinds when the rules set lists no category for the skill', () => {
      expect(
        kinds(
          { primaryCategories: new Set(['general']) },
          skill('Guard', 'chosen'),
        ),
      ).toEqual(['chosen_primary_skill', 'chosen_secondary_skill']);
    });

    it('offers both kinds when the position has no category data', () => {
      expect(
        kinds({}, inCategory(skill('Guard', 'random'), 'general')),
      ).toEqual(['random_primary_skill', 'random_secondary_skill']);
    });

    it('treats a category listed both ways as primary', () => {
      expect(
        kinds(
          {
            primaryCategories: new Set(['general']),
            secondaryCategories: new Set(['general']),
          },
          inCategory(skill('Guard', 'chosen'), 'general'),
        ),
      ).toEqual(['chosen_primary_skill']);
    });

    it('narrows the spend range to the kinds the gained skills allow', () => {
      const model = service.model(
        history({
          rulesSet: BB2020_SET,
          costs: BB2020,
          sppTotal: 14,
          primaryCategories: new Set(['general']),
          secondaryCategories: new Set(['strength']),
          skills: [
            inCategory(skill('Dodge', 'random'), 'general'),
            inCategory(skill('Guard', 'chosen'), 'general'),
          ],
        }),
      );

      expect(model.rows.map((row) => row.candidates)).toEqual([
        [{ advancementKind: 'random_primary_skill', sppCost: 3 }],
        [{ advancementKind: 'chosen_primary_skill', sppCost: 8 }],
      ]);
      // Any order, any kind: #1 is 3..6 and #2 is 4..8 over the union.
      expect(model.range).toEqual({
        spentMin: 7,
        spentMax: 14,
        unspentMin: 0,
        unspentMax: 7,
      });
    });

    it('leaves a fixed-threshold rules set priced by table roll', () => {
      const model = service.model(
        history({
          primaryCategories: new Set(['general']),
          skills: [inCategory(skill('Guard', 'chosen'), 'general')],
        }),
      );

      expect(model.rows[0]?.candidates).toEqual([
        { advancementKind: 'table_roll', sppCost: 6 },
      ]);
    });
  });

  it('prices a characteristic increase as a random characteristic roll', () => {
    const model = service.model(
      history({
        rulesSet: { id: 2, name: 'BB2020' },
        costs: BB2020,
        skills: [skill('Guard', 'random')],
        increases: [increase('ST')],
      }),
    );

    expect(model.rows[1]).toEqual({
      label: '+ST',
      kind: 'characteristic',
      storedSource: undefined,
      advancementNumber: 2,
      candidates: [{ advancementKind: 'random_characteristic', sppCost: 20 }],
      increaseOrder: { known: false, confirmed: false },
      increase: {
        characteristic: 'ST',
        advancementOrder: null,
        orderConfirmed: false,
      },
    });
    expect(model.range).toEqual({
      spentMin: 7,
      spentMax: 38,
      unspentMin: 2,
      unspentMax: 33,
    });
  });

  it('numbers skills and increases in their stored sequence', () => {
    const model = service.model(
      history({
        skills: [
          { ...skill('Block', 'advancement'), advancementOrder: 3 },
          { ...skill('Dodge', 'advancement'), advancementOrder: 1 },
        ],
        increases: [increase('AG', 2)],
      }),
    );

    expect(model.rows.map((row) => [row.label, row.advancementNumber])).toEqual(
      [
        ['Dodge', 1],
        ['+AG', 2],
        ['Block', 3],
      ],
    );
  });

  it('carries a stored increase order and its confirmation onto the row', () => {
    const model = service.model(
      history({
        increases: [
          { characteristic: 'AG', advancementOrder: 1, orderConfirmed: true },
        ],
      }),
    );

    expect(model.rows[0]?.increaseOrder).toEqual({
      known: true,
      confirmed: true,
    });
  });

  it('pins a confirmed increase to its order and numbers the rest around it', () => {
    const model = service.model(
      history({
        skills: [{ ...skill('Block', 'advancement'), advancementOrder: 1 }],
        increases: [
          increase('AG'),
          { characteristic: 'ST', advancementOrder: 3, orderConfirmed: true },
        ],
      }),
    );

    expect(model.rows.map((row) => [row.label, row.advancementNumber])).toEqual(
      [
        ['Block', 1],
        ['+ST', 3],
        ['+AG', 2],
      ],
    );
    expect(model.range).toEqual({
      spentMin: 31,
      spentMax: 31,
      unspentMin: 9,
      unspentMax: 9,
    });
  });

  const clashing = (model: ReturnType<AdvancementCostRangeService['model']>) =>
    model.rows.flatMap((row) => (row.orderClash === true ? [row.label] : []));

  it('models no range when a confirmed number lies past the paid advancements', () => {
    const model = service.model(
      history({
        skills: [{ ...skill('Block', 'advancement'), advancementOrder: 1 }],
        increases: [
          { characteristic: 'ST', advancementOrder: 3, orderConfirmed: true },
        ],
      }),
    );

    expect(model.rows.map((row) => [row.label, row.advancementNumber])).toEqual(
      [
        ['Block', 1],
        ['+ST', 3],
      ],
    );
    expect(clashing(model)).toEqual(['+ST']);
    expect(model.range).toBeUndefined();
    expect(model.unknownReason).toBe('order_clash');
  });

  it('models no range when two entries are confirmed at the same number', () => {
    const model = service.model(
      history({
        skills: [
          {
            ...skill('Block', 'advancement'),
            advancementOrder: 1,
            orderConfirmed: true,
          },
          {
            ...skill('Dodge', 'advancement'),
            advancementOrder: 2,
            orderConfirmed: true,
          },
        ],
        increases: [
          { characteristic: 'AG', advancementOrder: 2, orderConfirmed: true },
        ],
      }),
    );

    expect(clashing(model)).toEqual(['Dodge', '+AG']);
    expect(model.range).toBeUndefined();
    expect(model.unknownReason).toBe('order_clash');
  });

  it('models no range when an entry is confirmed at a house-rule number', () => {
    const model = service.model(
      history({
        costs: [...CRP, { ...FAN_FAVOURITE, advancementNumber: 2 }],
        skills: [
          { ...skill('Guard', 'advancement', FAN_FAVOURITE_ID) },
          { ...skill('Block', 'advancement'), advancementOrder: 1 },
        ],
        increases: [
          { characteristic: 'AG', advancementOrder: 2, orderConfirmed: true },
        ],
      }),
    );

    expect(clashing(model)).toEqual(['Guard', '+AG']);
    expect(model.unknownReason).toBe('order_clash');
  });

  it('models no range when a house-rule skill is confirmed at another number', () => {
    const model = service.model(
      history({
        costs: [...CRP, FAN_FAVOURITE],
        skills: [
          {
            ...skill('Guard', 'advancement', FAN_FAVOURITE_ID),
            advancementOrder: 1,
            orderConfirmed: true,
          },
        ],
      }),
    );

    expect(clashing(model)).toEqual(['Guard']);
    expect(model.unknownReason).toBe('order_clash');
  });

  it('accepts a house-rule skill confirmed at its own number', () => {
    const model = service.model(
      history({
        costs: [...CRP, FAN_FAVOURITE],
        skills: [
          {
            ...skill('Guard', 'advancement', FAN_FAVOURITE_ID),
            advancementOrder: 7,
            orderConfirmed: true,
          },
        ],
      }),
    );

    expect(clashing(model)).toEqual([]);
    expect(model.unknownReason).toBeUndefined();
  });

  it('pins a confirmed skill to its order and numbers the rest around it', () => {
    const model = service.model(
      history({
        skills: [
          {
            ...skill('Dodge', 'advancement'),
            advancementOrder: 2,
            orderConfirmed: true,
          },
          { ...skill('Block', 'advancement'), advancementOrder: 3 },
        ],
        increases: [increase('AG')],
      }),
    );

    expect(
      model.rows.map((row) => [
        row.label,
        row.advancementNumber,
        row.orderConfirmed,
      ]),
    ).toEqual([
      ['Dodge', 2, true],
      ['Block', 1, false],
      ['+AG', 3, undefined],
    ]);
  });

  it('pins a confirmed skill and a confirmed increase together, filling the gaps', () => {
    const model = service.model(
      history({
        skills: [
          {
            ...skill('Dodge', 'advancement'),
            advancementOrder: 3,
            orderConfirmed: true,
          },
          { ...skill('Block', 'advancement'), advancementOrder: null },
        ],
        increases: [
          increase('MA'),
          { characteristic: 'ST', advancementOrder: 1, orderConfirmed: true },
        ],
      }),
    );

    expect(model.rows.map((row) => [row.label, row.advancementNumber])).toEqual(
      [
        ['+ST', 1],
        ['Dodge', 3],
        ['Block', 2],
        ['+MA', 4],
      ],
    );
  });

  it('does not pin an unconfirmed increase order', () => {
    const model = service.model(
      history({
        skills: [{ ...skill('Block', 'advancement'), advancementOrder: 1 }],
        increases: [increase('ST', 3)],
      }),
    );

    expect(model.rows.map((row) => [row.label, row.advancementNumber])).toEqual(
      [
        ['Block', 1],
        ['+ST', 2],
      ],
    );
  });

  it('puts unknown-order entries last, skills before increases', () => {
    const model = service.model(
      history({
        skills: [
          { ...skill('Block', 'advancement'), advancementOrder: null },
          { ...skill('Dodge', 'advancement'), advancementOrder: 2 },
        ],
        increases: [increase('MA'), increase('ST', 1)],
      }),
    );

    expect(model.rows.map((row) => row.label)).toEqual([
      '+ST',
      'Dodge',
      'Block',
      '+MA',
    ]);
  });

  it('keeps starting skills first and a granted skill on its number', () => {
    const model = service.model(
      history({
        costs: [...CRP, FAN_FAVOURITE],
        skills: [
          {
            ...skill('Guard', 'advancement', FAN_FAVOURITE_ID),
            advancementOrder: 1,
          },
          skill('Block', 'starting'),
        ],
        increases: [increase('PA', 2), increase('AV', 3)],
      }),
    );

    expect(model.rows.map((row) => [row.label, row.advancementNumber])).toEqual(
      [
        ['Block', undefined],
        ['Guard', 7],
        ['+PA', 1],
        ['+AV', 2],
      ],
    );
  });

  it('prices increases without an order like the old counts', () => {
    const model = service.model(
      history({
        skills: [skill('Block', 'advancement')],
        increases: [increase('MA'), increase('AV'), increase('AV')],
      }),
    );

    expect(model.rows.map((row) => [row.label, row.advancementNumber])).toEqual(
      [
        ['Block', 1],
        ['+MA', 2],
        ['+AV', 3],
        ['+AV', 4],
      ],
    );
    expect(model.range).toEqual({
      spentMin: 51,
      spentMax: 51,
      unspentMin: -11,
      unspentMax: -11,
    });
  });

  it('makes starting skills and a free extra skill free and unnumbered', () => {
    const model = service.model(
      history({
        skills: [
          skill('Block', 'starting', 1),
          { ...skill('Tentacles', 'chosen', 2), isFreeExtra: true },
          skill('Guard', 'random', 3),
        ],
      }),
    );

    expect(model.rows.map((row) => [row.kind, row.advancementNumber])).toEqual([
      ['starting', undefined],
      ['free_extra', undefined],
      ['skill', 1],
    ]);
    expect(model.range?.spentMin).toBe(6);
    expect(model.range?.spentMax).toBe(6);
  });

  it('prices a league house-rule skill at its own number', () => {
    const six = ['A', 'B', 'C', 'D', 'E', 'F'].map((name, index) =>
      skill(name, 'advancement', index + 10),
    );
    const model = service.model(
      history({
        sppTotal: 320,
        costs: [...CRP, FAN_FAVOURITE],
        skills: [
          ...six,
          skill('Fan Favourite', 'advancement', FAN_FAVOURITE_ID),
        ],
      }),
    );

    expect(model.rows[6]).toEqual({
      label: 'Fan Favourite',
      kind: 'granted',
      storedSource: 'advancement',
      advancementNumber: 7,
      candidates: [{ advancementKind: 'granted_skill', sppCost: 125 }],
      skill: skill('Fan Favourite', 'advancement', FAN_FAVOURITE_ID),
    });
    expect(model.range).toEqual({
      spentMin: 301,
      spentMax: 301,
      unspentMin: 19,
      unspentMax: 19,
    });
  });

  it('keeps the house-rule number when fewer advancements were recorded', () => {
    const model = service.model(
      history({
        sppTotal: 400,
        costs: [...CRP, FAN_FAVOURITE],
        skills: [
          skill('A', 'advancement', 10),
          skill('Fan Favourite', 'advancement', FAN_FAVOURITE_ID),
        ],
      }),
    );

    expect(model.rows.map((row) => row.advancementNumber)).toEqual([1, 7]);
    expect(model.range?.spentMin).toBe(131);
  });

  it('gives no range when an advancement number has no cost row', () => {
    const seven = ['A', 'B', 'C', 'D', 'E', 'F', 'G'].map((name, index) =>
      skill(name, 'advancement', index + 10),
    );
    const model = service.model(history({ sppTotal: 400, skills: seven }));

    expect(model.rows[6]?.candidates).toEqual([]);
    expect(model.range).toBeUndefined();
    expect(model.unknownReason).toBe('unpriced_advancement');
  });

  it.each<[Partial<AdvancementHistory>, UnknownRangeReason]>([
    [{ isStarPlayer: true }, 'star_player'],
    [{ sppTotal: null }, 'no_total_spp'],
    [{ rulesSet: undefined }, 'no_rules_set'],
    [{ costs: [] }, 'no_costs'],
  ])('gives no range for %o', (overrides, reason) => {
    const model = service.model(history(overrides));

    expect(model.range).toBeUndefined();
    expect(model.unknownReason).toBe(reason);
  });

  it('numbers the other advancements around a house-rule number', () => {
    const model = service.model(
      history({
        costs: [...CRP, { ...FAN_FAVOURITE, advancementNumber: 2 }],
        skills: [
          skill('Block', 'advancement'),
          skill('Guard', 'advancement', FAN_FAVOURITE_ID),
          skill('Dodge', 'advancement'),
        ],
      }),
    );

    expect(model.rows.map((row) => [row.label, row.advancementNumber])).toEqual(
      [
        ['Block', 1],
        ['Guard', 2],
        ['Dodge', 3],
      ],
    );
  });

  it('counts a house-rule skill among the paid advancements a confirmed number may reach', () => {
    const model = service.model(
      history({
        costs: [...CRP, { ...FAN_FAVOURITE, advancementNumber: 1 }],
        skills: [
          skill('Guard', 'advancement', FAN_FAVOURITE_ID),
          {
            ...skill('Block', 'advancement'),
            advancementOrder: 2,
            orderConfirmed: true,
          },
        ],
      }),
    );

    expect(clashing(model)).toEqual([]);
    expect(model.unknownReason).toBeUndefined();
  });

  it('does not count starting skills among the paid advancements a confirmed number may reach', () => {
    const model = service.model(
      history({
        skills: [
          skill('Block', 'starting'),
          {
            ...skill('Dodge', 'advancement'),
            advancementOrder: 2,
            orderConfirmed: true,
          },
        ],
      }),
    );

    expect(clashing(model)).toEqual(['Dodge']);
    expect(model.unknownReason).toBe('order_clash');
  });

  it('is not fixed thresholds when a rules-set cost is not a table roll', () => {
    const model = service.model(
      history({
        costs: [cost(1, 'table_roll', 6), cost(1, 'random_primary_skill', 3)],
      }),
    );

    expect(model.fixedThresholds).toBe(false);
  });

  it('lists a row candidates in the canonical kind order whatever order the costs came in', () => {
    const model = service.model(
      history({
        costs: [
          cost(1, 'chosen_secondary_skill', 12),
          cost(1, 'random_primary_skill', 3),
          cost(1, 'chosen_primary_skill', 6),
        ],
        skills: [skill('Block', 'advancement')],
      }),
    );

    expect(model.rows[0]?.candidates).toEqual([
      { advancementKind: 'random_primary_skill', sppCost: 3 },
      { advancementKind: 'chosen_primary_skill', sppCost: 6 },
      { advancementKind: 'chosen_secondary_skill', sppCost: 12 },
    ]);
  });

  it('builds no rows when the era has no rules set', () => {
    const model = service.model(
      history({ rulesSet: undefined, skills: [skill('Block', 'chosen')] }),
    );

    expect(model.rows).toEqual([]);
    expect(model.rulesSetName).toBeUndefined();
  });
});
