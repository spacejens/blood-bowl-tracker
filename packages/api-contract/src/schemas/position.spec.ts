import { describe, expect, it } from 'vitest';

import {
  PositionSchema,
  RaceEraRefSchema,
  SyncPositionRaceErasResultSchema,
  SyncPositionRaceErasSchema,
  UpsertPositionSchema,
} from './position';

describe('position schemas', () => {
  it('keeps an explicit rename intent rather than stripping it', () => {
    expect(
      UpsertPositionSchema.parse({
        name: 'Ogre Blocker',
        renameExisting: true,
        externalIds: [
          { externalSystemId: 1, externalId: 'Ogre: Ogre Blocker' },
        ],
      }).renameExisting,
    ).toBe(true);
  });

  it('UpsertPositionSchema rejects an empty externalIds array', () => {
    expect(
      UpsertPositionSchema.safeParse({ name: 'X', externalIds: [] }).success,
    ).toBe(false);
  });
});

describe('position read and sync schemas', () => {
  it('PositionSchema keeps every field and coerces createdAt', () => {
    expect(
      PositionSchema.parse({
        id: 1,
        name: 'Blitzer',
        isStarPlayer: false,
        createdAt: '2026-01-01T00:00:00.000Z',
      }),
    ).toEqual({
      id: 1,
      name: 'Blitzer',
      isStarPlayer: false,
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
    });
  });

  it('RaceEraRefSchema keeps raceId and eraId', () => {
    expect(RaceEraRefSchema.parse({ raceId: 1, eraId: 2 })).toEqual({
      raceId: 1,
      eraId: 2,
    });
  });

  it('SyncPositionRaceErasSchema keeps the position and its race eras', () => {
    const input = { positionId: 3, raceEras: [{ raceId: 1, eraId: 2 }] };
    expect(SyncPositionRaceErasSchema.parse(input)).toEqual(input);
  });

  it('SyncPositionRaceErasResultSchema keeps the position and era ids', () => {
    const result = { positionId: 3, raceEraIds: [7, 8] };
    expect(SyncPositionRaceErasResultSchema.parse(result)).toEqual(result);
  });
});
