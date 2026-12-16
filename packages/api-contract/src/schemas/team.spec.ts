import { describe, expect, it } from 'vitest';

import { TeamSchema, UpsertTeamSchema } from './team';

describe('team schemas', () => {
  it('keeps an explicit rename intent rather than stripping it', () => {
    expect(
      UpsertTeamSchema.parse({
        name: 'Gyttjevrålarna FC',
        renameExisting: true,
        externalIds: [{ externalSystemId: 1, externalId: '40g' }],
      }).renameExisting,
    ).toBe(true);
  });

  it('UpsertTeamSchema rejects an empty externalIds array', () => {
    expect(
      UpsertTeamSchema.safeParse({ name: 'X', externalIds: [] }).success,
    ).toBe(false);
  });

  it('keeps eraExternalIds for a single era', () => {
    expect(
      UpsertTeamSchema.parse({
        name: 'X',
        eras: [5],
        eraExternalIds: [{ externalSystemId: 1, externalId: 'roster-1' }],
        externalIds: [{ externalSystemId: 1, externalId: 'x' }],
      }).eraExternalIds,
    ).toEqual([{ externalSystemId: 1, externalId: 'roster-1' }]);
  });

  it('leaves eraExternalIds undefined when omitted', () => {
    expect(
      UpsertTeamSchema.parse({
        name: 'X',
        externalIds: [{ externalSystemId: 1, externalId: 'x' }],
      }).eraExternalIds,
    ).toBeUndefined();
  });

  it.each([
    ['no era', []],
    ['two eras', [5, 6]],
  ])('rejects eraExternalIds with %s', (_label, eras) => {
    expect(
      UpsertTeamSchema.safeParse({
        name: 'X',
        eras,
        eraExternalIds: [{ externalSystemId: 1, externalId: 'roster-1' }],
        externalIds: [{ externalSystemId: 1, externalId: 'x' }],
      }).success,
    ).toBe(false);
  });

  it('accepts an empty eraExternalIds with any number of eras', () => {
    expect(
      UpsertTeamSchema.safeParse({
        name: 'X',
        eras: [5, 6],
        eraExternalIds: [],
        externalIds: [{ externalSystemId: 1, externalId: 'x' }],
      }).success,
    ).toBe(true);
  });
});

describe('TeamSchema', () => {
  it('keeps every field and coerces createdAt', () => {
    expect(
      TeamSchema.parse({
        id: 1,
        name: 'Gyttjevrålarna FC',
        raceId: 2,
        coachId: 3,
        eras: [{ id: 4, eraId: 5 }],
        createdAt: '2026-01-01T00:00:00.000Z',
      }),
    ).toEqual({
      id: 1,
      name: 'Gyttjevrålarna FC',
      raceId: 2,
      coachId: 3,
      eras: [{ id: 4, eraId: 5 }],
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
    });
  });
});
