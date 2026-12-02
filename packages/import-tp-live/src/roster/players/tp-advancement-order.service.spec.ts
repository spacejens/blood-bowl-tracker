import type { PlayerSkillEntry } from '@blood-bowl-tracker/api-contract';
import type { PlayerCharacteristicCounts } from '@blood-bowl-tracker/domain-enums';
import type { StoredPlayerAdvancement } from '@blood-bowl-tracker/game-data';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { TpAdvancementOrderService } from './tp-advancement-order.service';

const counts = (
  overrides: Partial<PlayerCharacteristicCounts> = {},
): PlayerCharacteristicCounts => ({
  MA: 0,
  ST: 0,
  AG: 0,
  PA: 0,
  AV: 0,
  ...overrides,
});
const storedIncrease = (
  o: Partial<StoredPlayerAdvancement>,
): StoredPlayerAdvancement => ({
  skillId: null,
  attributeValue: null,
  characteristic: 'AG',
  source: 'characteristic',
  advancementOrder: null,
  orderConfirmed: false,
  isFreeExtra: false,
  ...o,
});
const storedSkill = (
  o: Partial<StoredPlayerAdvancement>,
): StoredPlayerAdvancement => ({
  skillId: 7,
  attributeValue: null,
  characteristic: null,
  source: 'chosen',
  advancementOrder: 1,
  orderConfirmed: false,
  isFreeExtra: false,
  ...o,
});
const gained = (skillId: number, order: number): PlayerSkillEntry => ({
  playerId: 1,
  skillId,
  source: 'chosen',
  attributeValue: null,
  advancementOrder: order,
});
const starting = (skillId: number): PlayerSkillEntry => ({
  playerId: 1,
  skillId,
  source: 'starting',
  attributeValue: null,
});
const increaseEntry = (
  characteristic: PlayerSkillEntry['characteristic'],
  advancementOrder: number | null,
  orderConfirmed?: true,
): PlayerSkillEntry => ({
  playerId: 1,
  source: 'characteristic',
  characteristic,
  advancementOrder,
  ...(orderConfirmed ? { orderConfirmed } : {}),
});

describe('TpAdvancementOrderService', () => {
  let service: TpAdvancementOrderService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [TpAdvancementOrderService],
    }).compile();
    service = moduleRef.get(TpAdvancementOrderService);
  });

  describe('characteristicEntries', () => {
    it('sends nothing when the increases are unknown', () => {
      expect(service.characteristicEntries(1, undefined)).toEqual([]);
    });

    it('sends one entry of unknown order per increase, in stat-line order', () => {
      expect(
        service.characteristicEntries(1, counts({ AV: 1, MA: 2 })),
      ).toEqual([
        increaseEntry('MA', null),
        increaseEntry('MA', null),
        increaseEntry('AV', null),
      ]);
    });
  });

  describe('liveEntries', () => {
    it('numbers every paid advancement from 1, unconfirmed, for a player with nothing stored', () => {
      expect(
        service.liveEntries({
          playerId: 1,
          skillEntries: [gained(7, 1)],
          increases: counts({ AG: 1 }),
          stored: [],
        }),
      ).toEqual({
        entries: [gained(7, 1), increaseEntry('AG', 2)],
        pendingIndexes: [],
        firstNumber: 1,
      });
    });

    it('leaves every paid advancement pending when nothing is stored and the spend can be checked', () => {
      // TP lists the free extra first; it keeps its list position, outside
      // the paid numbering, so skill 7 is 1.
      expect(
        service.liveEntries({
          playerId: 1,
          skillEntries: [
            starting(5),
            { ...gained(9, 1), isFreeExtra: true },
            gained(7, 2),
            gained(8, 3),
          ],
          increases: counts({ AG: 1 }),
          stored: [],
          checkSpend: true,
        }),
      ).toEqual({
        entries: [
          starting(5),
          { ...gained(9, 1), isFreeExtra: true },
          gained(7, 1),
          gained(8, 2),
          increaseEntry('AG', 3),
        ],
        pendingIndexes: [2, 3, 4],
        firstNumber: 1,
      });
    });

    it('leaves nothing pending when nothing is stored and nothing was paid for', () => {
      expect(
        service.liveEntries({
          playerId: 1,
          skillEntries: [starting(5)],
          increases: counts(),
          stored: [],
          checkSpend: true,
        }),
      ).toEqual({ entries: [starting(5)], pendingIndexes: [], firstNumber: 1 });
    });

    it('treats a bulk import with nothing stored like a live one', () => {
      expect(
        service.liveEntries({
          playerId: 1,
          skillEntries: [gained(7, 1)],
          increases: counts({ ST: 1 }),
          stored: [],
          checkSpend: true,
          bulk: true,
        }),
      ).toEqual({
        entries: [gained(7, 1), increaseEntry('ST', 2)],
        pendingIndexes: [0, 1],
        firstNumber: 1,
      });
    });

    it('sends a player with a stored confirmed paid advancement as TP lists him in a bulk import', () => {
      // A bulk snapshot cannot tell when the unstored advancements were taken.
      expect(
        service.liveEntries({
          playerId: 1,
          skillEntries: [gained(7, 1), gained(8, 2)],
          increases: counts({ AG: 1 }),
          stored: [storedSkill({ orderConfirmed: true })],
          checkSpend: true,
          bulk: true,
        }),
      ).toEqual({
        entries: [gained(7, 1), gained(8, 2), increaseEntry('AG', null)],
        pendingIndexes: [],
        firstNumber: 2,
      });
    });

    it('keeps the history of a bulk player with one confirmed among unconfirmed stored rows', () => {
      expect(
        service.liveEntries({
          playerId: 1,
          skillEntries: [gained(7, 1), gained(8, 2)],
          increases: counts({ AG: 1 }),
          stored: [
            storedSkill({}),
            storedSkill({ skillId: 8, advancementOrder: 2 }),
            storedIncrease({ advancementOrder: 3, orderConfirmed: true }),
          ],
          checkSpend: true,
          bulk: true,
        }),
      ).toEqual({
        entries: [gained(7, 1), gained(8, 2), increaseEntry('AG', null)],
        pendingIndexes: [],
        firstNumber: 4,
      });
    });

    it('numbers a bulk player with only unconfirmed paid rows stored from 1, pending', () => {
      // An earlier pass that could not confirm the order is no history to
      // keep: the player is planned as if nothing were stored. TP lists the
      // free extra first; it keeps its list position.
      expect(
        service.liveEntries({
          playerId: 1,
          skillEntries: [
            { ...gained(9, 1), isFreeExtra: true },
            gained(7, 2),
            gained(8, 3),
          ],
          increases: counts({ AG: 1 }),
          stored: [
            storedSkill({ skillId: 9, isFreeExtra: true }),
            storedSkill({ advancementOrder: 2 }),
            storedSkill({ skillId: 8, advancementOrder: 3 }),
            storedIncrease({ advancementOrder: null }),
          ],
          checkSpend: true,
          bulk: true,
        }),
      ).toEqual({
        entries: [
          { ...gained(9, 1), isFreeExtra: true },
          gained(7, 1),
          gained(8, 2),
          increaseEntry('AG', 3),
        ],
        pendingIndexes: [1, 2, 3],
        firstNumber: 1,
      });
    });

    it('numbers a bulk player with only unconfirmed paid rows stored from 1, unconfirmed, when the spend cannot be checked', () => {
      expect(
        service.liveEntries({
          playerId: 1,
          skillEntries: [gained(7, 4), gained(8, 5)],
          increases: counts({ ST: 1 }),
          stored: [
            storedSkill({ advancementOrder: 4 }),
            storedSkill({ skillId: 8, advancementOrder: 5 }),
            storedIncrease({ characteristic: 'ST', advancementOrder: 6 }),
          ],
          checkSpend: false,
          bulk: true,
        }),
      ).toEqual({
        entries: [gained(7, 1), gained(8, 2), increaseEntry('ST', 3)],
        pendingIndexes: [],
        firstNumber: 1,
      });
    });

    it('numbers a bulk player with only starting skills stored from 1, pending', () => {
      // A stored starting skill is no paid history to keep.
      expect(
        service.liveEntries({
          playerId: 1,
          skillEntries: [starting(5), gained(7, 1), gained(8, 2)],
          increases: counts({ ST: 1 }),
          stored: [
            storedSkill({
              skillId: 5,
              source: 'starting',
              advancementOrder: null,
            }),
          ],
          checkSpend: true,
          bulk: true,
        }),
      ).toEqual({
        entries: [
          starting(5),
          gained(7, 1),
          gained(8, 2),
          increaseEntry('ST', 3),
        ],
        pendingIndexes: [1, 2, 3],
        firstNumber: 1,
      });
    });

    it('numbers a bulk player with only a free extra stored from 1, pending', () => {
      // TP lists the free extra first; it keeps its list position.
      expect(
        service.liveEntries({
          playerId: 1,
          skillEntries: [{ ...gained(9, 1), isFreeExtra: true }, gained(7, 2)],
          increases: counts(),
          stored: [storedSkill({ skillId: 9, isFreeExtra: true })],
          checkSpend: true,
          bulk: true,
        }),
      ).toEqual({
        entries: [{ ...gained(9, 1), isFreeExtra: true }, gained(7, 1)],
        pendingIndexes: [1],
        firstNumber: 1,
      });
    });

    it('leaves a lone advancement unconfirmed in a bulk import with only starting skills stored', () => {
      // A bulk snapshot cannot tell the lone skill is the player's only paid
      // advancement, so it counts as a player with nothing stored.
      expect(
        service.liveEntries({
          playerId: 1,
          skillEntries: [starting(5), gained(7, 1)],
          increases: undefined,
          stored: [
            storedSkill({
              skillId: 5,
              source: 'starting',
              advancementOrder: null,
            }),
          ],
          checkSpend: false,
          bulk: true,
        }),
      ).toEqual({
        entries: [starting(5), gained(7, 1)],
        pendingIndexes: [],
        firstNumber: 1,
      });
    });

    it('confirms a lone new skill in a live import when only a starting skill is stored', () => {
      expect(
        service.liveEntries({
          playerId: 1,
          skillEntries: [starting(5), gained(7, 1)],
          increases: undefined,
          stored: [
            storedSkill({
              skillId: 5,
              source: 'starting',
              advancementOrder: null,
            }),
          ],
          checkSpend: false,
        }),
      ).toEqual({
        entries: [starting(5), { ...gained(7, 1), orderConfirmed: true }],
        pendingIndexes: [],
        firstNumber: 1,
      });
    });

    it('keeps a stored starting skill as stored when a bulk player is planned afresh', () => {
      expect(
        service.liveEntries({
          playerId: 1,
          skillEntries: [gained(5, 2), gained(7, 3)],
          increases: undefined,
          stored: [
            storedSkill({
              skillId: 5,
              source: 'starting',
              advancementOrder: null,
            }),
          ],
          checkSpend: false,
          bulk: true,
        }),
      ).toEqual({
        entries: [gained(5, 2), gained(7, 1)],
        pendingIndexes: [],
        firstNumber: 1,
      });
    });

    it('confirms a lone new increase at the number after the stored paid advancements', () => {
      // stored: skill 7 (paid), a free extra (not counted), one AG of unknown order (paid)
      expect(
        service.liveEntries({
          playerId: 1,
          skillEntries: [gained(7, 1), { ...gained(9, 2), isFreeExtra: true }],
          increases: counts({ AG: 2 }),
          stored: [
            storedSkill({}),
            storedSkill({ skillId: 9, advancementOrder: 2, isFreeExtra: true }),
            storedIncrease({}),
          ],
        }),
      ).toEqual({
        entries: [
          gained(7, 1),
          { ...gained(9, 2), isFreeExtra: true },
          increaseEntry('AG', null),
          increaseEntry('AG', 3, true),
        ],
        pendingIndexes: [],
        firstNumber: 3,
      });
    });

    it('leaves a lone new increase pending and unconfirmed when the spend can be checked', () => {
      expect(
        service.liveEntries({
          playerId: 1,
          skillEntries: [gained(7, 1)],
          increases: counts({ ST: 1 }),
          stored: [storedSkill({})],
          checkSpend: true,
        }),
      ).toEqual({
        entries: [gained(7, 1), increaseEntry('ST', 2)],
        pendingIndexes: [1],
        firstNumber: 2,
      });
    });

    it('confirms a lone new increase when the spend cannot be checked', () => {
      expect(
        service.liveEntries({
          playerId: 1,
          skillEntries: [gained(7, 1)],
          increases: counts({ ST: 1 }),
          stored: [storedSkill({})],
          checkSpend: false,
        }),
      ).toEqual({
        entries: [gained(7, 1), increaseEntry('ST', 2, true)],
        pendingIndexes: [],
        firstNumber: 2,
      });
    });

    it('never counts a stored starting skill as a paid advancement', () => {
      expect(
        service.liveEntries({
          playerId: 1,
          skillEntries: [],
          increases: counts({ ST: 1 }),
          stored: [
            storedSkill({
              skillId: 5,
              source: 'starting',
              advancementOrder: null,
            }),
            storedSkill({}),
          ],
        }),
      ).toEqual({
        entries: [increaseEntry('ST', 2, true)],
        pendingIndexes: [],
        firstNumber: 2,
      });
    });

    it('confirms a lone new skill', () => {
      expect(
        service.liveEntries({
          playerId: 1,
          skillEntries: [gained(7, 1), gained(8, 2)],
          increases: counts(),
          stored: [storedSkill({})],
        }),
      ).toEqual({
        entries: [gained(7, 1), { ...gained(8, 2), orderConfirmed: true }],
        pendingIndexes: [],
        firstNumber: 2,
      });
    });

    it('sends entries as they are when nothing is new', () => {
      expect(
        service.liveEntries({
          playerId: 1,
          skillEntries: [gained(7, 1)],
          increases: counts({ AG: 1 }),
          stored: [
            storedSkill({}),
            storedIncrease({ advancementOrder: 2, orderConfirmed: true }),
          ],
        }),
      ).toEqual({
        entries: [gained(7, 1), increaseEntry('AG', 2, true)],
        pendingIndexes: [],
        firstNumber: 3,
      });
    });

    it('leaves several new advancements pending, appended unconfirmed in fallback order', () => {
      expect(
        service.liveEntries({
          playerId: 1,
          skillEntries: [gained(7, 1), gained(8, 5)],
          increases: counts({ ST: 1 }),
          stored: [storedSkill({})],
        }),
      ).toEqual({
        entries: [gained(7, 1), gained(8, 2), increaseEntry('ST', 3)],
        pendingIndexes: [1, 2],
        firstNumber: 2,
      });
    });

    it('never counts a new free extra as a new advancement', () => {
      expect(
        service.liveEntries({
          playerId: 1,
          skillEntries: [
            gained(7, 1),
            { ...gained(9, 2), isFreeExtra: true },
            gained(8, 3),
          ],
          increases: counts(),
          stored: [storedSkill({})],
        }).entries[2],
      ).toEqual({ ...gained(8, 2), orderConfirmed: true });
    });

    it('resends only the best-ranked stored increases when the count fell', () => {
      expect(
        service.liveEntries({
          playerId: 1,
          skillEntries: [],
          increases: counts({ AG: 1 }),
          stored: [
            storedIncrease({ advancementOrder: null }),
            storedIncrease({ advancementOrder: 4, orderConfirmed: true }),
          ],
        }).entries,
      ).toEqual([increaseEntry('AG', 4, true)]);
    });

    it('prefers an ordered stored increase over an unordered one', () => {
      expect(
        service.liveEntries({
          playerId: 1,
          skillEntries: [],
          increases: counts({ AG: 1 }),
          stored: [
            storedIncrease({ advancementOrder: null }),
            storedIncrease({ advancementOrder: 3 }),
          ],
        }).entries,
      ).toEqual([increaseEntry('AG', 3)]);
    });

    it('prefers a confirmed stored increase over an ordered unconfirmed one', () => {
      expect(
        service.liveEntries({
          playerId: 1,
          skillEntries: [],
          increases: counts({ AG: 1 }),
          stored: [
            storedIncrease({ advancementOrder: 1 }),
            storedIncrease({ advancementOrder: 2, orderConfirmed: true }),
          ],
        }).entries,
      ).toEqual([increaseEntry('AG', 2, true)]);
    });

    it('prefers the lower order among equally ranked stored increases', () => {
      expect(
        service.liveEntries({
          playerId: 1,
          skillEntries: [],
          increases: counts({ AG: 1 }),
          stored: [
            storedIncrease({ advancementOrder: 5 }),
            storedIncrease({ advancementOrder: 2 }),
          ],
        }).entries,
      ).toEqual([increaseEntry('AG', 2)]);
    });

    it('sends only the skills when the increases are unknown', () => {
      expect(
        service.liveEntries({
          playerId: 1,
          skillEntries: [gained(7, 1)],
          increases: undefined,
          stored: [storedSkill({})],
        }).entries,
      ).toEqual([gained(7, 1)]);
    });
  });

  describe('liveEntries with the gained order known', () => {
    it('numbers the skills as listed and reports their known order', () => {
      // Listed in row-id order: 8 before 7, the free extra between them.
      expect(
        service.liveEntries({
          playerId: 1,
          skillEntries: [
            starting(5),
            gained(8, 1),
            { ...gained(9, 2), isFreeExtra: true },
            gained(7, 3),
          ],
          increases: counts({ AG: 1 }),
          stored: [],
          checkSpend: true,
          gainedOrderKnown: true,
        }),
      ).toEqual({
        entries: [
          starting(5),
          gained(8, 1),
          { ...gained(9, 2), isFreeExtra: true },
          gained(7, 2),
          increaseEntry('AG', 3),
        ],
        pendingIndexes: [1, 3, 4],
        orderedIndexes: [1, 3],
        firstNumber: 1,
      });
    });

    it('reports the known order of new skills after a stored baseline', () => {
      expect(
        service.liveEntries({
          playerId: 1,
          skillEntries: [gained(7, 1), gained(9, 2), gained(8, 3)],
          increases: counts({ ST: 1 }),
          stored: [storedSkill({ orderConfirmed: true })],
          gainedOrderKnown: true,
        }),
      ).toEqual({
        entries: [
          gained(7, 1),
          gained(9, 2),
          gained(8, 3),
          increaseEntry('ST', 4),
        ],
        pendingIndexes: [1, 2, 3],
        orderedIndexes: [1, 2],
        firstNumber: 2,
      });
    });

    it('reports no known order with fewer than two pending skills', () => {
      const plan = service.liveEntries({
        playerId: 1,
        skillEntries: [gained(7, 1)],
        increases: counts({ ST: 1 }),
        stored: [],
        checkSpend: true,
        gainedOrderKnown: true,
      });

      expect(plan.pendingIndexes).toEqual([0, 1]);
      expect(plan).not.toHaveProperty('orderedIndexes');
    });

    it('reports no known order for a bulk player sent as TP lists him', () => {
      const plan = service.liveEntries({
        playerId: 1,
        skillEntries: [gained(7, 1), gained(8, 2)],
        increases: undefined,
        stored: [storedSkill({ orderConfirmed: true })],
        checkSpend: true,
        bulk: true,
        gainedOrderKnown: true,
      });

      expect(plan).toEqual({
        entries: [gained(7, 1), gained(8, 2)],
        pendingIndexes: [],
        firstNumber: 2,
      });
    });
  });
});
