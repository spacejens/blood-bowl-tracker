import { describe, expect, it } from 'vitest';

import {
  BATCH_001,
  BATCH_012,
  BATCH_019,
  listBatches,
  readBatch,
  readFile,
  readRawBatch,
} from './curated-data.test-helpers';
import type { ManualDataFile } from './manual-data-file.schema';

/** The curated position of every trophy in trophy lists, by trophy name. */
const SORT_ORDER: Readonly<Record<string, number>> = {
  'Major Gold': 10,
  'Major Silver': 20,
  'Major Bronze': 30,
  'Major Best Stunty': 40,
  'Major Wooden Spoon': 50,
  'Dungeon Bowl Gold': 60,
  'Dungeon Bowl Silver': 70,
  'Dungeon Bowl Bronze': 80,
  'Minor Gold': 90,
  'Cabal Vision Cup': 100,
  Ogretoberfest: 110,
  'Chaos Cup': 120,
  'Champion of tLoEG': 130,
  'Stunty Leeg': 140,
  'Fright Night': 150,
  Snöbollskrieg: 160,
  'Moot Mania': 170,
  NAA: 180,
  'Blitzmania!': 190,
  'Legendary Player': 300,
  Bierhallenführer: 310,
  'Gudarnas Förkämpe': 320,
  'Season MVP': 400,
  'Top Scorer': 410,
  'Most Violent Player': 420,
  'Deadliest Player': 430,
  'Top Fouler': 440,
  'Top Thrower': 450,
  'Top Intercepter': 460,
  'Most SPP': 470,
  'Minor Top Scorer': 500,
  'Minor Most Violent Player': 510,
  'Minor Deadliest Player': 520,
  'Minor Top Fouler': 530,
  'Minor Top Thrower': 540,
  'Minor Top Intercepter': 550,
  'Minor Most SPP': 560,
  'Trogen Tjänst': 9999,
};

type TrophyEntry = ManualDataFile['trophies'][number];

/** Every trophy as the batches before 019 leave it: a later entry replaces an earlier one of the same name. */
function trophiesBefore019(): TrophyEntry[] {
  const byName = new Map<string, TrophyEntry>();
  for (const name of listBatches().filter((other) => other < BATCH_019)) {
    for (const trophy of readBatch(name).trophies) {
      byName.set(trophy.name, trophy);
    }
  }
  return byName.values().toArray();
}

describe('curated batch 019 trophy sort order', () => {
  const batch = () => readBatch(BATCH_019);

  it('holds only trophies and the systems they reference', () => {
    expect(Object.keys(readRawBatch(BATCH_019)).sort()).toEqual([
      'externalSystems',
      'trophies',
    ]);
  });

  it('declares each external system as batch 001 or 012 does', () => {
    const earlier = [
      ...readFile(BATCH_001, 'trophies.json5').externalSystems,
      ...readFile(BATCH_012, 'trophies.json5').externalSystems,
    ];
    const declared = batch().externalSystems;

    expect(declared.map((system) => system.name).sort()).toEqual([
      'Name',
      'tloeg.bbleague.se',
      'tourplay.net',
    ]);
    for (const system of declared) {
      expect(earlier).toContainEqual(system);
    }
  });

  it('restates every earlier trophy unchanged apart from its sort order', () => {
    expect(batch().trophies).toEqual(
      trophiesBefore019().map((trophy) => ({
        ...trophy,
        sortOrder: SORT_ORDER[trophy.name],
      })),
    );
  });

  it('gives every curated trophy its curated sort order, and no two the same', () => {
    const stated = Object.fromEntries(
      batch().trophies.map((trophy) => [trophy.name, trophy.sortOrder]),
    );

    expect(stated).toEqual(SORT_ORDER);
    expect(batch().trophies).toHaveLength(38);
    expect(new Set(Object.values(stated)).size).toBe(38);
  });

  it('states no sort order in any earlier batch', () => {
    for (const name of listBatches().filter((other) => other < BATCH_019)) {
      for (const trophy of readBatch(name).trophies) {
        expect(trophy.sortOrder).toBeUndefined();
      }
    }
  });
});
