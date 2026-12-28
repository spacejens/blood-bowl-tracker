import { describe, expect, it } from 'vitest';

import {
  ImportTpCompetitionSchema,
  TpCompetitionImportResultSchema,
  TpCompetitionTournamentSchema,
} from './tp-competition';

const input = {
  tournament: { id: 18442, name: 'Säsong 30', slug: 'tloegbbl-sasong-30' },
  playedDates: ['2026-01-10T00:00:00.000Z'],
  era: 'Fourth era',
  participantRosterIds: ['163386', 'bdc37d92-e867-4968-b3aa-ced1ff984414'],
  awards: [
    { id: 24112, awardType: 1, rosterId: '179769' },
    {
      id: 24113,
      awardType: 100,
      name: 'Best Stunty',
      rosterId: 'bdc37d92-e867-4968-b3aa-ced1ff984414',
      fallbackRosterId: '220540',
    },
  ],
};

describe('ImportTpCompetitionSchema', () => {
  it('accepts a competition, turning its ISO played dates into dates', () => {
    const parsed = ImportTpCompetitionSchema.parse(input);

    expect(parsed.playedDates).toEqual([new Date('2026-01-10T00:00:00.000Z')]);
    expect(parsed.awards).toEqual(input.awards);
    expect(parsed.participantRosterIds).toEqual([
      '163386',
      'bdc37d92-e867-4968-b3aa-ced1ff984414',
    ]);
  });

  it('rejects a numeric participant roster id', () => {
    expect(
      ImportTpCompetitionSchema.safeParse({
        ...input,
        participantRosterIds: [163386],
      }).success,
    ).toBe(false);
  });

  it("accepts the tournament's playoff places, and does without them", () => {
    const withPlaces = {
      ...input,
      tournament: { ...input.tournament, playoffPlaces: 6 },
    };

    expect(
      ImportTpCompetitionSchema.parse(withPlaces).tournament.playoffPlaces,
    ).toBe(6);
    expect(
      ImportTpCompetitionSchema.parse(input).tournament.playoffPlaces,
    ).toBeUndefined();
  });

  it('rejects an empty era', () => {
    expect(
      ImportTpCompetitionSchema.safeParse({ ...input, era: '' }).success,
    ).toBe(false);
  });

  it('accepts and drops an externalSystemName an older client still sends', () => {
    const parsed = ImportTpCompetitionSchema.parse({
      ...input,
      externalSystemName: 'tourplay.net',
    });

    expect(parsed).not.toHaveProperty('externalSystemName');
  });

  it('rejects a numeric award fallback roster id', () => {
    expect(
      ImportTpCompetitionSchema.safeParse({
        ...input,
        awards: [
          { id: 1, awardType: 1, rosterId: '163386', fallbackRosterId: 220540 },
        ],
      }).success,
    ).toBe(false);
  });

  it('rejects an award with no roster id', () => {
    expect(
      ImportTpCompetitionSchema.safeParse({
        ...input,
        awards: [{ id: 1, awardType: 1 }],
      }).success,
    ).toBe(false);
  });
});

describe('TpCompetitionImportResultSchema', () => {
  it('requires one result per stage', () => {
    const one = { success: true, imported: 1, errors: [] };
    expect(
      TpCompetitionImportResultSchema.safeParse({
        competition: one,
        participation: one,
        trophyAwards: one,
      }).success,
    ).toBe(true);
    expect(
      TpCompetitionImportResultSchema.safeParse({
        competition: one,
        participation: one,
      }).success,
    ).toBe(false);
  });
});

describe('TpCompetitionTournamentSchema', () => {
  it('requires the tournament slug', () => {
    expect(
      TpCompetitionTournamentSchema.safeParse({ id: 18442, name: 'Säsong 30' })
        .success,
    ).toBe(false);
    expect(
      TpCompetitionTournamentSchema.parse({
        id: 18442,
        name: 'Säsong 30',
        slug: 'tloegbbl-sasong-30',
      }),
    ).toEqual({ id: 18442, name: 'Säsong 30', slug: 'tloegbbl-sasong-30' });
  });

  it('rejects an empty name or a non-integer id', () => {
    expect(
      TpCompetitionTournamentSchema.safeParse({ id: 1, name: '', slug: 's' })
        .success,
    ).toBe(false);
    expect(
      TpCompetitionTournamentSchema.safeParse({ id: 1.5, name: 'x', slug: 's' })
        .success,
    ).toBe(false);
  });
});
