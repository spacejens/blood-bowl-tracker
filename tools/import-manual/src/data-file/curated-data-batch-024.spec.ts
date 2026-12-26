import { defined } from '@blood-bowl-tracker/test-support';
import { describe, expect, it } from 'vitest';

import {
  BATCH_001,
  BATCH_023,
  BATCH_024,
  readBatch,
  readFile,
  readRawBatch,
} from './curated-data.test-helpers';

const minorSeason25 = [{ system: 'tloeg.bbleague.se', id: '74' }];

describe('curated batch 024 Minor Season 25 end date', () => {
  it('holds only the external system, end date and id of the competition', () => {
    expect(readRawBatch(BATCH_024)).toEqual({
      externalSystems: [
        { name: 'tloeg.bbleague.se', category: 'imported_data_source' },
      ],
      competitions: [{ endDate: '2023-06-14', externalIds: minorSeason25 }],
    });
  });

  it('ends the competition on the last day of its own era', () => {
    const seeded = readFile(BATCH_001, 'competitions.json5').competitions.find(
      (competition) =>
        competition.externalIds.some(
          ({ system, id }) => system === 'tloeg.bbleague.se' && id === '74',
        ),
    );
    const era = readBatch(BATCH_023).eras.find(
      ({ name }) => name === seeded?.era?.id,
    );

    expect(era?.endDate).toBeDefined();
    expect(defined(readBatch(BATCH_024).competitions[0]).endDate).toBe(
      era?.endDate,
    );
  });
});
