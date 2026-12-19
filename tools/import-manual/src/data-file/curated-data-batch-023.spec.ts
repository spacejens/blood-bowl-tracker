import { describe, expect, it } from 'vitest';

import {
  BATCH_001,
  BATCH_023,
  readBatch,
  readFile,
  readRawBatch,
} from './curated-data.test-helpers';

const nameId = (name: string) => [{ system: 'Name', id: name }];

/** The day before an ISO day. */
const dayBefore = (day: string): string => {
  const date = new Date(`${day}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(0, 10);
};

describe('curated batch 023 era end dates', () => {
  const eras = () => readBatch(BATCH_023).eras;
  const seed = () => readFile(BATCH_001, 'eras.json5').eras;

  it('holds only eras and the Name system', () => {
    expect(Object.keys(readRawBatch(BATCH_023)).sort()).toEqual([
      'eras',
      'externalSystems',
    ]);
    expect(readBatch(BATCH_023).externalSystems).toEqual([
      { name: 'Name', category: 'bookkeeping' },
    ]);
  });

  it('restates only the name, end date and Name id of each era', () => {
    expect(eras()).toEqual([
      {
        name: 'First era',
        endDate: '2021-08-31',
        rulesSets: [],
        externalIds: nameId('First era'),
      },
      {
        name: 'Second era',
        endDate: '2023-06-14',
        rulesSets: [],
        externalIds: nameId('Second era'),
      },
      {
        name: 'Third era',
        endDate: '2025-12-31',
        rulesSets: [],
        externalIds: nameId('Third era'),
      },
    ]);
  });

  it.each([
    ['First era', 'Second era'],
    ['Second era', 'Third era'],
    ['Third era', 'Fourth era'],
  ])('ends %s the day before %s starts', (ended, next) => {
    const corrected = eras().find((era) => era.name === ended);
    const following = seed().find((era) => era.name === next);

    expect(following?.startDate).toBeDefined();
    expect(corrected?.endDate).toBe(dayBefore(following?.startDate ?? ''));
  });
});
