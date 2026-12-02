import { describe, expect, it } from 'vitest';

import { CoachSchema, UpsertCoachSchema } from './coach';

describe('coach schemas', () => {
  it('keeps an explicit rename intent rather than stripping it', () => {
    expect(
      UpsertCoachSchema.parse({
        name: 'Andreas G',
        renameExisting: true,
        externalIds: [{ externalSystemId: 1, externalId: 'Andreas' }],
      }).renameExisting,
    ).toBe(true);
  });
});

describe('CoachSchema', () => {
  it('keeps id and name and coerces createdAt', () => {
    expect(
      CoachSchema.parse({
        id: 1,
        name: 'Andreas G',
        createdAt: '2026-01-01T00:00:00.000Z',
      }),
    ).toEqual({
      id: 1,
      name: 'Andreas G',
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
    });
  });
});
