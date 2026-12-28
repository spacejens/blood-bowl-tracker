import { describe, expect, it } from 'vitest';

import {
  BATCH_001,
  BATCH_025,
  listBatches,
  readBatch,
} from './curated-data.test-helpers';

describe('curated batch 025 Season MVP nominations', () => {
  it('restates Season MVP exactly as batch 001 curates it, accepting nominations', () => {
    const seeded = readBatch(BATCH_001).trophies.find(
      (trophy) => trophy.name === 'Season MVP',
    );

    expect(seeded).toBeDefined();
    expect(readBatch(BATCH_025).trophies).toEqual([
      { ...seeded, acceptsNominations: true },
    ]);
  });

  it('is the first batch to state whether a trophy accepts nominations', () => {
    for (const name of listBatches().filter((other) => other < BATCH_025)) {
      for (const trophy of readBatch(name).trophies) {
        expect(trophy.acceptsNominations).toBeUndefined();
      }
    }
  });
});
