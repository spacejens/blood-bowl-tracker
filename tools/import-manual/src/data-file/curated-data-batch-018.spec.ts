import { describe, expect, it } from 'vitest';

import {
  BATCH_001,
  BATCH_018,
  listBatches,
  readBatch,
  readFile,
  readRawBatch,
} from './curated-data.test-helpers';

describe('curated batch 018 BB2025 Very Long Legs TP id', () => {
  const batch = () => readBatch(BATCH_018);

  it('holds only the skill and the systems it references', () => {
    expect(Object.keys(readRawBatch(BATCH_018)).sort()).toEqual([
      'externalSystems',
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

  it('adds TP skill 243 to Very Long Legs under its existing Name id', () => {
    expect(batch().skills).toEqual([
      {
        name: 'Very Long Legs',
        externalIds: [
          { system: 'Name', id: 'Very Long Legs' },
          { system: 'tourplay.net', id: '243' },
        ],
      },
    ]);
  });

  it('restates a skill batch 001 curates, with the same Name id', () => {
    const seed = readBatch(BATCH_001).skills.find(
      (skill) => skill.name === 'Very Long Legs',
    );

    expect(seed?.externalIds).toContainEqual({
      system: 'Name',
      id: 'Very Long Legs',
    });
  });

  it('claims a tourplay.net id no earlier batch curates', () => {
    const earlierIds = new Set(
      listBatches()
        .filter((name) => name < BATCH_018)
        .flatMap((name) => readBatch(name).skills)
        .flatMap((skill) =>
          skill.externalIds.map((id) => `${id.system}|${id.id}`),
        ),
    );

    expect(earlierIds).not.toContain('tourplay.net|243');
  });
});
