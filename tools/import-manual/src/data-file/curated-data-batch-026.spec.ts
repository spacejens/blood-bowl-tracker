import { describe, expect, it } from 'vitest';

import {
  BATCH_001,
  BATCH_026,
  listBatches,
  readBatch,
} from './curated-data.test-helpers';

const LEADER_TROPHIES = [
  'Top Scorer',
  'Most Violent Player',
  'Deadliest Player',
  'Top Fouler',
  'Top Thrower',
  'Most SPP',
];

describe('curated batch 026 season leader nominations', () => {
  it('restates the six trophies exactly as batch 001 curates them, nominating leaders', () => {
    const seeded = readBatch(BATCH_001).trophies.filter((trophy) =>
      LEADER_TROPHIES.includes(trophy.name),
    );

    expect(seeded.map((trophy) => trophy.name)).toEqual(LEADER_TROPHIES);
    expect(readBatch(BATCH_026).trophies).toEqual(
      seeded.map((trophy) => ({ ...trophy, nominatesSeasonLeaders: true })),
    );
  });

  it('is the first batch to state whether a trophy nominates season leaders', () => {
    for (const name of listBatches().filter((other) => other < BATCH_026)) {
      for (const trophy of readBatch(name).trophies) {
        expect(trophy.nominatesSeasonLeaders).toBeUndefined();
      }
    }
  });
});
