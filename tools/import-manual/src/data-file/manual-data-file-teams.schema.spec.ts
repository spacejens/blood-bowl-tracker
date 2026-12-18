import { describe, expect, it } from 'vitest';

import { ManualDataFileSchema } from './manual-data-file.schema';

const era = { system: 'Name', id: 'Third era' };
const uuid = {
  system: 'tourplay.net',
  id: '11106fa7-2679-4ed5-9846-8f8c0902c86e',
};
const entry = {
  name: 'Redfoot Juniorz',
  externalIds: [{ system: 'tourplay.net', id: '46578' }],
};

describe('ManualDataFileSchema teams eraExternalIds', () => {
  it('keeps eraExternalIds beside exactly one era', () => {
    expect(
      ManualDataFileSchema.parse({
        teams: [{ ...entry, eras: [era], eraExternalIds: [uuid] }],
      }).teams[0].eraExternalIds,
    ).toEqual([uuid]);
  });

  it('leaves an omitted eraExternalIds undefined', () => {
    expect(
      ManualDataFileSchema.parse({ teams: [{ ...entry, eras: [era] }] })
        .teams[0].eraExternalIds,
    ).toBeUndefined();
  });

  it.each([
    ['no era', undefined],
    ['an empty era list', []],
    ['two eras', [era, { system: 'Name', id: 'Fourth era' }]],
  ])('rejects eraExternalIds with %s', (_label, eras) => {
    const result = ManualDataFileSchema.safeParse({
      teams: [{ ...entry, eras, eraExternalIds: [uuid] }],
    });

    expect(result.success).toBe(false);
    expect(result.error?.issues).toContainEqual(
      expect.objectContaining({
        message: 'eraExternalIds needs exactly one era',
        path: ['teams', 0, 'eraExternalIds'],
      }),
    );
  });

  it('rejects an empty eraExternalIds list', () => {
    expect(
      ManualDataFileSchema.safeParse({
        teams: [{ ...entry, eras: [era], eraExternalIds: [] }],
      }).success,
    ).toBe(false);
  });

  it('rejects an eraExternalIds ref without an id', () => {
    expect(
      ManualDataFileSchema.safeParse({
        teams: [
          {
            ...entry,
            eras: [era],
            eraExternalIds: [{ system: 'tourplay.net' }],
          },
        ],
      }).success,
    ).toBe(false);
  });

  it('still accepts several eras when eraExternalIds is absent', () => {
    expect(
      ManualDataFileSchema.safeParse({
        teams: [
          { ...entry, eras: [era, { system: 'Name', id: 'Fourth era' }] },
        ],
      }).success,
    ).toBe(true);
  });
});
