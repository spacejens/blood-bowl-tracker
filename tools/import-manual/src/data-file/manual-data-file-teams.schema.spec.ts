import { defined } from '@blood-bowl-tracker/test-support';
import { describe, expect, it } from 'vitest';

import { ManualDataFileSchema } from './manual-data-file.schema';

const era = { system: 'Name', id: 'Third era' };
const otherEra = { system: 'Name', id: 'Fourth era' };
const uuid = {
  system: 'tourplay.net',
  id: '11106fa7-2679-4ed5-9846-8f8c0902c86e',
};
const entry = {
  name: 'Redfoot Juniorz',
  externalIds: [{ system: 'tourplay.net', id: '46578' }],
};

describe('ManualDataFileSchema teams era externalIds', () => {
  it('keeps an era externalIds when it is the only era', () => {
    expect(
      ManualDataFileSchema.parse({
        teams: [{ ...entry, eras: [{ ...era, externalIds: [uuid] }] }],
      }).teams[0]?.eras,
    ).toEqual([{ ...era, externalIds: [uuid] }]);
  });

  it('leaves an omitted era externalIds undefined', () => {
    const parsed = ManualDataFileSchema.parse({
      teams: [{ ...entry, eras: [era] }],
    });

    expect(defined(parsed.teams[0]?.eras[0]).externalIds).toBeUndefined();
  });

  it.each([
    ['first', [{ ...era, externalIds: [uuid] }, otherEra]],
    ['second', [era, { ...otherEra, externalIds: [uuid] }]],
  ])('rejects externalIds on the %s of two eras', (_label, eras) => {
    const result = ManualDataFileSchema.safeParse({
      teams: [{ ...entry, eras }],
    });

    expect(result.success).toBe(false);
    expect(result.error?.issues).toContainEqual(
      expect.objectContaining({
        message: 'an era with externalIds needs to be the only era',
        path: ['teams', 0, 'eras'],
      }),
    );
  });

  it('rejects an empty era externalIds list', () => {
    expect(
      ManualDataFileSchema.safeParse({
        teams: [{ ...entry, eras: [{ ...era, externalIds: [] }] }],
      }).success,
    ).toBe(false);
  });

  it('rejects an era externalIds ref without an id', () => {
    expect(
      ManualDataFileSchema.safeParse({
        teams: [
          {
            ...entry,
            eras: [{ ...era, externalIds: [{ system: 'tourplay.net' }] }],
          },
        ],
      }).success,
    ).toBe(false);
  });

  it('still accepts several eras when none has externalIds', () => {
    expect(
      ManualDataFileSchema.safeParse({
        teams: [{ ...entry, eras: [era, otherEra] }],
      }).success,
    ).toBe(true);
  });
});
