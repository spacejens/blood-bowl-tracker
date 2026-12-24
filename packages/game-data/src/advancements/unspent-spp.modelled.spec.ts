import { describe, expect, it } from 'vitest';

import {
  BB2020,
  bb2020Costs,
  characteristicIncreases,
  CRP,
  crpCosts,
  ERA,
  gainedSkills,
  modelledUnspentSppFor,
  playerRow,
} from './unspent-spp.test-helpers';

const CRP_ERA = [{ eraId: ERA, rulesSetId: CRP }];
const BB2020_ERA = [{ eraId: ERA, rulesSetId: BB2020 }];

/** BB2020, total 30, two gained skills: unspent 4 to 23, next cost 6. */
function typePriced(unspentSpp: number | null) {
  return {
    players: [playerRow({ sppTotal: 30, unspentSpp })],
    eraRulesSets: BB2020_ERA,
    playerSkills: gainedSkills(2),
    costs: bb2020Costs(),
  };
}

describe('UnspentSppService.modelledForPlayers', () => {
  it('hands the stored figure on without letting it change the range', async () => {
    expect(await modelledUnspentSppFor(typePriced(10))).toEqual({
      pricingModel: 'kind_priced',
      result: {
        status: 'known',
        totalSpp: 30,
        advancementsGained: 2,
        spentMin: 7,
        spentMax: 26,
        unspentMin: 4,
        unspentMax: 23,
        cheapestNextCost: 6,
        coversAnother: 'maybe',
      },
      storedUnspentSpp: 10,
      nextCosts: [6],
    });
  });

  it('gives each fitting rules set its own next cost', async () => {
    // CRP's next costs 10, BB2020's 4. Rules set 99 has no cost rows, so it
    // prices nothing and has no next cost.
    const modelled = await modelledUnspentSppFor({
      players: [playerRow({ sppTotal: 20, unspentSpp: 5 })],
      eraRulesSets: [...CRP_ERA, ...BB2020_ERA, { eraId: ERA, rulesSetId: 99 }],
      playerSkills: characteristicIncreases(1),
      costs: [...crpCosts(), ...bb2020Costs()],
    });
    expect(modelled?.nextCosts).toEqual([10, 4]);
  });

  it('has no next costs for a player it cannot work out', async () => {
    expect(
      await modelledUnspentSppFor({
        players: [playerRow({ isStarPlayer: true, unspentSpp: 3 })],
      }),
    ).toMatchObject({
      result: { status: 'unknown', reason: 'star_player' },
      storedUnspentSpp: 3,
      nextCosts: [],
    });
  });

  it('prices against the totals it is given', async () => {
    const modelled = await modelledUnspentSppFor(
      {
        players: [playerRow({ sppTotal: 40 })],
        eraRulesSets: CRP_ERA,
        playerSkills: gainedSkills(3),
        costs: crpCosts(),
      },
      new Map([[1, 50]]),
    );
    expect(modelled).toMatchObject({
      pricingModel: 'fixed_threshold',
      result: { totalSpp: 50, unspentMin: 19, unspentMax: 19 },
    });
  });

  it('reports the pricing model even when the history does not fit', async () => {
    // Seven table rolls cannot fit a six-row CRP table.
    expect(
      await modelledUnspentSppFor({
        players: [playerRow({ sppTotal: 400 })],
        eraRulesSets: CRP_ERA,
        playerSkills: gainedSkills(7),
        costs: crpCosts(),
      }),
    ).toEqual({
      pricingModel: 'fixed_threshold',
      result: { status: 'unknown', reason: 'inconsistent_history' },
      storedUnspentSpp: null,
      nextCosts: [],
    });
  });

  it('has no pricing model when the rules sets disagree or are missing', async () => {
    const disagreeing = await modelledUnspentSppFor({
      players: [playerRow({ sppTotal: 20 })],
      eraRulesSets: [...CRP_ERA, ...BB2020_ERA],
      costs: [...crpCosts(), ...bb2020Costs()],
    });
    const missing = await modelledUnspentSppFor({
      players: [playerRow({ sppTotal: 20 })],
    });

    expect(disagreeing).toBeDefined();
    expect(disagreeing?.pricingModel).toBeUndefined();
    expect(missing).toBeDefined();
    expect(missing?.pricingModel).toBeUndefined();
  });
});
