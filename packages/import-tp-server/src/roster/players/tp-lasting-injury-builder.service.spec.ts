import type { RulesSet } from '@blood-bowl-tracker/api-contract';
import {
  CharacteristicDirectionService,
  LastingReductionService,
} from '@blood-bowl-tracker/game-rules';
import type { TpRosterPlayer } from '@blood-bowl-tracker/parse-tp';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { TpLastingInjuryBuilderService } from './tp-lasting-injury-builder.service';

/** BB2020 and every other rules set TP covers: AG/PA/AV are roll targets. */
const bb2020: RulesSet = {
  id: 900,
  name: 'BB2020',
  moveFormat: 'bare',
  strengthFormat: 'bare',
  agilityFormat: 'plus',
  passingFormat: 'plus',
  armourFormat: 'plus',
  lastingInjuriesNeverHeal: false,
  createdAt: new Date('2026-01-01'),
};

/** A pre-BB2020 rules set: every characteristic is a plain number. */
const crp: RulesSet = {
  ...bb2020,
  id: 800,
  name: 'CRP',
  agilityFormat: 'bare',
  passingFormat: 'absent',
  armourFormat: 'bare',
  lastingInjuriesNeverHeal: true,
};

function player(overrides: Partial<TpRosterPlayer> = {}): TpRosterPlayer {
  return {
    id: 2616375,
    name: 'Shezbeth Queen of Lies',
    number: 5,
    lineUpMasterId: 971,
    rosterId: '179572',
    fallbackPositionName: 'Halfling Catcher',
    isBigGuy: false,
    totalStarPlayerPoints: 21,
    lastingInjuries: { nigglingInjuries: 0, canPlayNextGame: true },
    characteristics: {
      move: 5,
      strength: 2,
      agility: 3,
      passing: 4,
      armour: 7,
    },
    positionTemplate: {
      move: 5,
      strength: 2,
      agility: 3,
      passing: 4,
      armour: 7,
    },
    ...overrides,
  };
}

const CLEAN = {
  missNextGame: false,
  nigglingInjuryCount: 0,
  moveReductionCount: 0,
  strengthReductionCount: 0,
  agilityReductionCount: 0,
  passingReductionCount: 0,
  armourReductionCount: 0,
};

describe('TpLastingInjuryBuilderService', () => {
  let service: TpLastingInjuryBuilderService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      // A pure chain, passed real so the counts are the real ones.
      providers: [
        TpLastingInjuryBuilderService,
        LastingReductionService,
        CharacteristicDirectionService,
      ],
    }).compile();
    service = moduleRef.get(TpLastingInjuryBuilderService);
  });

  it('reports an uninjured player as clean', () => {
    expect(
      service.forRosterPlayer({ player: player(), rulesSet: bb2020 }),
    ).toEqual(CLEAN);
  });

  it("maps TP's canPlayNextGame onto miss-next-game", () => {
    expect(
      service.forRosterPlayer({
        player: player({
          lastingInjuries: { nigglingInjuries: 0, canPlayNextGame: false },
        }),
        rulesSet: bb2020,
      }),
    ).toEqual({ ...CLEAN, missNextGame: true });
  });

  it('carries the niggling-injury count straight across', () => {
    expect(
      service.forRosterPlayer({
        player: player({
          lastingInjuries: { nigglingInjuries: 3, canPlayNextGame: true },
        }),
        rulesSet: bb2020,
      }),
    ).toEqual({ ...CLEAN, nigglingInjuryCount: 3 });
  });

  it('detects a lowered Armour target as a reduction under plus formats', () => {
    // Shezbeth Queen of Lies: av 6 against the template's 7. Armour is a
    // target the OPPONENT rolls, so a lower number is worse for the player.
    expect(
      service.forRosterPlayer({
        player: player({
          characteristics: {
            move: 5,
            strength: 2,
            agility: 3,
            passing: 4,
            armour: 6,
          },
        }),
        rulesSet: bb2020,
      }),
    ).toEqual({ ...CLEAN, armourReductionCount: 1 });
  });

  it('detects a raised Passing target as a reduction under plus formats', () => {
    // Arbaghakh the Gluttonous: pa 5 against the template's 4. Passing is a
    // target the PLAYER rolls, so a higher number is worse.
    expect(
      service.forRosterPlayer({
        player: player({
          characteristics: {
            move: 5,
            strength: 2,
            agility: 3,
            passing: 5,
            armour: 7,
          },
        }),
        rulesSet: bb2020,
      }),
    ).toEqual({ ...CLEAN, passingReductionCount: 1 });
  });

  it('detects a raised Agility target as a reduction under plus formats', () => {
    expect(
      service.forRosterPlayer({
        player: player({
          characteristics: {
            move: 5,
            strength: 2,
            agility: 5,
            passing: 4,
            armour: 7,
          },
        }),
        rulesSet: bb2020,
      }),
    ).toEqual({ ...CLEAN, agilityReductionCount: 2 });
  });

  it('does not mistake an advancement for a reduction', () => {
    // Shezbeth again: ma 6 against the template's 5 is an advancement under
    // `bare`, and it sits on the SAME entry as her real -1 AV injury.
    expect(
      service.forRosterPlayer({
        player: player({
          characteristics: {
            move: 6,
            strength: 2,
            agility: 3,
            passing: 4,
            armour: 6,
          },
        }),
        rulesSet: bb2020,
      }),
    ).toEqual({ ...CLEAN, armourReductionCount: 1 });
  });

  it('treats a lower number as worse for every characteristic under bare formats', () => {
    expect(
      service.forRosterPlayer({
        player: player({
          characteristics: {
            move: 4,
            strength: 2,
            agility: 2,
            passing: 4,
            armour: 6,
          },
          positionTemplate: {
            move: 5,
            strength: 2,
            agility: 3,
            passing: 4,
            armour: 7,
          },
        }),
        rulesSet: crp,
      }),
    ).toEqual({
      ...CLEAN,
      moveReductionCount: 1,
      agilityReductionCount: 1,
      armourReductionCount: 1,
    });
  });

  it('detects a lowered Strength under bare formats as a reduction', () => {
    expect(
      service.forRosterPlayer({
        player: player({
          characteristics: {
            move: 5,
            strength: 1,
            agility: 3,
            passing: 4,
            armour: 7,
          },
        }),
        rulesSet: crp,
      }),
    ).toEqual({ ...CLEAN, strengthReductionCount: 1 });
  });

  it('never reports a raised Strength as a reduction', () => {
    expect(
      service.forRosterPlayer({
        player: player({
          characteristics: {
            move: 5,
            strength: 3,
            agility: 3,
            passing: 4,
            armour: 7,
          },
        }),
        rulesSet: crp,
      }),
    ).toEqual(CLEAN);
  });

  it('never compares a characteristic the rules set does not have', () => {
    expect(
      service.forRosterPlayer({
        player: player({
          characteristics: {
            move: 5,
            strength: 2,
            agility: 3,
            passing: 9,
            armour: 7,
          },
          positionTemplate: {
            move: 5,
            strength: 2,
            agility: 3,
            passing: 4,
            armour: 7,
          },
        }),
        rulesSet: crp,
      }),
    ).toEqual(CLEAN);
  });

  it('never reports a reduction for a characteristic the rules set does not have, even when lower', () => {
    expect(
      service.forRosterPlayer({
        player: player({
          characteristics: {
            move: 5,
            strength: 2,
            agility: 3,
            passing: 2,
            armour: 7,
          },
        }),
        rulesSet: crp,
      }),
    ).toEqual(CLEAN);
  });

  it('records the live half and no reductions when the template is missing', () => {
    // A mercenary hire has no catalog entry, so no baseline to diff against.
    // The niggling count and miss-next-game are still real and still sent.
    const untemplated = player({
      lastingInjuries: { nigglingInjuries: 1, canPlayNextGame: false },
    });
    delete untemplated.positionTemplate;

    expect(
      service.forRosterPlayer({
        player: untemplated,
        rulesSet: bb2020,
      }),
    ).toEqual({ ...CLEAN, nigglingInjuryCount: 1, missNextGame: true });
  });

  it('records the live half and no reductions when the rules set is unresolved', () => {
    expect(
      service.forRosterPlayer({
        player: player({
          lastingInjuries: { nigglingInjuries: 1, canPlayNextGame: true },
        }),
        rulesSet: undefined,
      }),
    ).toEqual({ ...CLEAN, nigglingInjuryCount: 1 });
  });

  it('sends nothing at all for a player carrying no live state', () => {
    // A match-embedded-only entry. An omitted group leaves whatever is
    // already stored untouched, which beats overwriting real state with
    // zeroes inferred from an absence.
    const stateless = player();
    delete stateless.lastingInjuries;

    expect(
      service.forRosterPlayer({
        player: stateless,
        rulesSet: bb2020,
      }),
    ).toBeUndefined();
  });

  it('detects a raised Agility target as a reduction under plus_zero_legal formats', () => {
    // plus_zero_legal is a roll-target format just like plus: agility is a
    // target the PLAYER rolls, so a higher stored number is still worse.
    expect(
      service.forRosterPlayer({
        player: player({
          characteristics: {
            move: 5,
            strength: 2,
            agility: 5,
            passing: 4,
            armour: 7,
          },
        }),
        rulesSet: { ...bb2020, agilityFormat: 'plus_zero_legal' },
      }),
    ).toEqual({ ...CLEAN, agilityReductionCount: 2 });
  });

  it('does not report a reduction when a roll-target characteristic has improved', () => {
    // Under plus/plus_zero_legal, agility and passing are roll targets the
    // PLAYER rolls, so a LOWER stored number than the template is an
    // advancement, not a reduction — the gap must floor at 0.
    expect(
      service.forRosterPlayer({
        player: player({
          characteristics: {
            move: 5,
            strength: 2,
            agility: 2,
            passing: 3,
            armour: 7,
          },
        }),
        rulesSet: bb2020,
      }),
    ).toEqual(CLEAN);
  });

  it('sends no reductions when the player carries no characteristics', () => {
    const uncharacterised = player();
    delete uncharacterised.characteristics;

    expect(
      service.forRosterPlayer({
        player: uncharacterised,
        rulesSet: bb2020,
      }),
    ).toEqual(CLEAN);
  });

  describe('when the roster states the modifiers', () => {
    const ZERO = { MA: 0, ST: 0, AG: 0, PA: 0, AV: 0 };

    it("takes every reduction count from TP's own", () => {
      expect(
        service.forRosterPlayer({
          player: player({
            characteristicModifiers: {
              increases: ZERO,
              reductions: { MA: 1, ST: 2, AG: 3, PA: 4, AV: 5 },
            },
          }),
          rulesSet: bb2020,
        }),
      ).toEqual({
        ...CLEAN,
        moveReductionCount: 1,
        strengthReductionCount: 2,
        agilityReductionCount: 3,
        passingReductionCount: 4,
        armourReductionCount: 5,
      });
    });

    it('records a reduction an increase on the same characteristic hides', () => {
      // The current line equals the template, so the comparison sees nothing.
      expect(
        service.forRosterPlayer({
          player: player({
            characteristicModifiers: {
              increases: { ...ZERO, AV: 1 },
              reductions: { ...ZERO, AV: 1 },
            },
          }),
          rulesSet: bb2020,
        }),
      ).toEqual({ ...CLEAN, armourReductionCount: 1 });
    });

    it('ignores a gap to the template that TP reports no reduction for', () => {
      expect(
        service.forRosterPlayer({
          player: player({
            characteristics: {
              move: 4,
              strength: 2,
              agility: 3,
              passing: 4,
              armour: 7,
            },
            characteristicModifiers: { increases: ZERO, reductions: ZERO },
          }),
          rulesSet: bb2020,
        }),
      ).toEqual(CLEAN);
    });

    it('needs no characteristics, template or rules set', () => {
      const bare = player({
        lastingInjuries: { nigglingInjuries: 1, canPlayNextGame: false },
        characteristicModifiers: {
          increases: ZERO,
          reductions: { ...ZERO, MA: 1 },
        },
      });
      delete bare.characteristics;
      delete bare.positionTemplate;

      expect(
        service.forRosterPlayer({
          player: bare,
          rulesSet: undefined,
        }),
      ).toEqual({
        ...CLEAN,
        missNextGame: true,
        nigglingInjuryCount: 1,
        moveReductionCount: 1,
      });
    });

    it('sends nothing without the live lasting-injury state', () => {
      // The upsert takes all seven fields or none, and the other two are not
      // known here.
      const stateless = player({
        characteristicModifiers: {
          increases: ZERO,
          reductions: { ...ZERO, MA: 1 },
        },
      });
      delete stateless.lastingInjuries;

      expect(
        service.forRosterPlayer({
          player: stateless,
          rulesSet: bb2020,
        }),
      ).toBeUndefined();
    });
  });
});
