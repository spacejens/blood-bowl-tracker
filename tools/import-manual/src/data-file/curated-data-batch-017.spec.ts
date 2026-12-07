import { describe, expect, it } from 'vitest';

import {
  BATCH_001,
  BATCH_017,
  listBatches,
  readBatch,
  readFile,
  readRawBatch,
} from './curated-data.test-helpers';

/** The two BB2025 skills TP publishes only as a numeric skillMasterId, by name and TP id. */
const SQUIG_SKILLS = [
  { name: 'Squig Restraint', tp: '310' },
  { name: 'Squig Rage', tp: '311' },
];

describe('curated batch 017 BB2025 Squig skills', () => {
  const batch = () => readBatch(BATCH_017);

  it('holds only skills, their categories and the systems they reference', () => {
    expect(Object.keys(readRawBatch(BATCH_017)).sort()).toEqual([
      'externalSystems',
      'skillRulesSets',
      'skills',
    ]);
  });

  it('declares the Name and tourplay.net systems as batch 001 does', () => {
    const declared = batch().externalSystems;
    const seed = readFile(BATCH_001, 'skills.json5').externalSystems;

    expect(declared).toEqual([
      { name: 'tourplay.net', category: 'imported_data_source' },
      { name: 'Name', category: 'bookkeeping' },
    ]);
    for (const system of declared) {
      expect(seed).toContainEqual(system);
    }
  });

  it('registers each Squig skill under its own name and its TP id', () => {
    expect(batch().skills).toEqual(
      SQUIG_SKILLS.map(({ name, tp }) => ({
        name,
        externalIds: [
          { system: 'Name', id: name },
          { system: 'tourplay.net', id: tp },
        ],
      })),
    );
  });

  it('curates each Squig skill as a non-elite BB2025 trait', () => {
    expect(batch().skillRulesSets).toEqual(
      SQUIG_SKILLS.map(({ name }) => ({
        skill: { system: 'Name', id: name },
        rulesSet: { system: 'Name', id: 'BB2025' },
        category: 'trait',
        isElite: false,
      })),
    );
  });

  it('registers every skill its categories reference', () => {
    // On a scratch import this batch applies after the first TP pass, which
    // cannot create these skills: TP gives them no name. The resolver is a
    // pure lookup, so an unregistered skill would drop its category row.
    const names = new Set(batch().skills.map((skill) => skill.name));

    for (const entry of batch().skillRulesSets) {
      expect(names).toContain(entry.skill.id);
    }
  });

  it('curates only rules sets batch 001 declares', () => {
    const rulesSets = new Set(
      readBatch(BATCH_001).rulesSets.flatMap((entry) =>
        entry.externalIds.map((id) => id.id),
      ),
    );

    for (const entry of batch().skillRulesSets) {
      expect(rulesSets).toContain(entry.rulesSet.id);
    }
  });

  it('claims no skill name or external id an earlier batch already curates', () => {
    const earlier = listBatches()
      .filter((name) => name < BATCH_017)
      .flatMap((name) => readBatch(name).skills);
    const earlierNames = new Set(earlier.map((skill) => skill.name));
    const earlierIds = new Set(
      earlier.flatMap((skill) =>
        skill.externalIds.map((id) => `${id.system}|${id.id}`),
      ),
    );

    for (const skill of batch().skills) {
      expect(earlierNames).not.toContain(skill.name);
      for (const id of skill.externalIds) {
        expect(earlierIds).not.toContain(`${id.system}|${id.id}`);
      }
    }
  });
});
