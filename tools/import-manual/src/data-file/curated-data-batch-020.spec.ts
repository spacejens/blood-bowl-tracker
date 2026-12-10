import { describe, expect, it } from 'vitest';

import { BATCH_020, listBatches, readBatch } from './curated-data.test-helpers';

/** How many players the batch fills, as the generator reported. */
const FILL_COUNT = 119;

describe('curated batch 020 TP fills of players whose competitions ended', () => {
  const batch = () => readBatch(BATCH_020);

  it('holds only player fills and the systems they reference', () => {
    const sections = Object.entries(batch())
      .filter(([, entries]) => entries.length > 0)
      .map(([section]) => section)
      .sort();

    expect(sections).toEqual(['externalSystems', 'incompletePlayerFills']);
  });

  it('declares the Name and tourplay.net systems it references', () => {
    expect(batch().externalSystems).toEqual([
      { name: 'Name', category: 'bookkeeping' },
      { name: 'tourplay.net', category: 'imported_data_source' },
    ]);
  });

  it('fills each TP player once, none an earlier batch filled', () => {
    const ids = batch().incompletePlayerFills.map((entry) => entry.player.id);
    const earlier = new Set(
      listBatches()
        .filter((name) => name < BATCH_020)
        .flatMap((name) =>
          readBatch(name).incompletePlayerFills.map((entry) => entry.player.id),
        ),
    );

    expect(ids).toHaveLength(FILL_COUNT);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.filter((id) => earlier.has(id))).toEqual([]);
  });

  it('names only TP players', () => {
    for (const entry of batch().incompletePlayerFills) {
      expect(entry.player.system).toBe('tourplay.net');
    }
  });

  it('names every skill under the Name system', () => {
    for (const entry of batch().incompletePlayerFills) {
      for (const skill of entry.startingSkills) {
        const ref = 'skill' in skill ? skill.skill : skill;
        expect(ref.system).toBe('Name');
      }
      for (const advancement of entry.advancements) {
        if ('skill' in advancement) {
          expect(advancement.skill.system).toBe('Name');
        }
      }
    }
  });

  it('never leaves more unspent than the total, and all of it for a player with no advancements', () => {
    for (const entry of batch().incompletePlayerFills) {
      expect(entry.unspentSpp).toBeLessThanOrEqual(entry.sppTotal);
      if (entry.advancements.length === 0) {
        expect(entry.unspentSpp).toBe(entry.sppTotal);
      }
    }
  });
});
