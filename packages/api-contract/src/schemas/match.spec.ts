import { MATCH_CATEGORIES } from '@blood-bowl-tracker/domain-enums';
import { describe, expect, it } from 'vitest';

import {
  MatchSchema,
  ResolveMatchOutcomesResultSchema,
  ResolveMatchOutcomesSchema,
  UpsertMatchSchema,
} from './match';

describe('UpsertMatchSchema', () => {
  const valid = {
    competitionId: 1,
    playedAt: new Date('2021-09-25'),
    name: 'Final',
    externalIds: [{ externalSystemId: 1, externalId: '89' }],
  };

  it('accepts a match with a name', () => {
    const parsed = UpsertMatchSchema.parse(valid);
    expect(parsed.name).toBe('Final');
    expect(parsed.teamEraIds).toEqual([]);
  });

  it('accepts a match with no name', () => {
    const { name, ...withoutName } = valid;
    void name;
    const parsed = UpsertMatchSchema.parse(withoutName);
    expect(parsed.name).toBeUndefined();
  });

  it('UpsertMatchSchema accepts an externalIds-only payload', () => {
    const parsed = UpsertMatchSchema.parse({
      externalIds: [{ externalSystemId: 1, externalId: '89' }],
    });
    expect(parsed.name).toBeUndefined();
    expect(parsed.competitionId).toBeUndefined();
    expect(parsed.playedAt).toBeUndefined();
    expect(parsed.teamEraIds).toEqual([]);
  });

  it('accepts an optional scheduledAt and coerces it to a Date', () => {
    const parsed = UpsertMatchSchema.parse({
      externalIds: [{ externalSystemId: 1, externalId: '7' }],
      scheduledAt: '2027-01-05T19:00:00Z',
    });
    expect(parsed.scheduledAt?.toISOString()).toBe('2027-01-05T19:00:00.000Z');
    expect(parsed.playedAt).toBeUndefined();
  });

  it('leaves scheduledAt undefined when absent', () => {
    expect(UpsertMatchSchema.parse(valid).scheduledAt).toBeUndefined();
  });

  it('accepts a null scheduledAt, which clears a stored one, without coercing it to a date', () => {
    const parsed = UpsertMatchSchema.parse({
      externalIds: [{ externalSystemId: 1, externalId: '7' }],
      scheduledAt: null,
    });
    expect(parsed.scheduledAt).toBeNull();
  });

  it('coerces an ISO date-time string playedAt to a Date', () => {
    const parsed = UpsertMatchSchema.parse({
      ...valid,
      playedAt: '2021-09-25T18:30:00Z',
    });
    expect(parsed.playedAt).toBeInstanceOf(Date);
    expect(parsed.playedAt?.toISOString()).toBe('2021-09-25T18:30:00.000Z');
  });

  it('still accepts a Date playedAt unchanged', () => {
    const parsed = UpsertMatchSchema.parse({
      ...valid,
      playedAt: new Date('2021-09-25T00:00:00.000Z'),
    });
    expect(parsed.playedAt?.toISOString()).toBe('2021-09-25T00:00:00.000Z');
  });

  it('rejects a playedAt string that is not a date', () => {
    expect(() =>
      UpsertMatchSchema.parse({ ...valid, playedAt: 'not a date' }),
    ).toThrow();
  });

  it('rejects an empty externalIds array', () => {
    expect(
      UpsertMatchSchema.safeParse({ name: 'X', externalIds: [] }).success,
    ).toBe(false);
  });
});

describe('MatchSchema', () => {
  it('includes the name field', () => {
    const parsed = MatchSchema.parse({
      id: 1,
      competitionId: 2,
      teamEraIds: [],
      name: 'Semifinal',
      category: 'season_semi_final',
      playedAt: new Date('2021-09-25'),
      scheduledAt: null,
      createdAt: new Date('2026-01-01'),
    });
    expect(parsed.name).toBe('Semifinal');
  });
});

describe('MatchSchema for a match that is not yet played', () => {
  const upcoming = {
    id: 9,
    competitionId: 2,
    teamEraIds: [1, 2],
    name: 'Round 4',
    category: 'normal',
    playedAt: null,
    scheduledAt: '2027-01-05T19:00:00Z',
    createdAt: '2026-12-21T10:00:00Z',
  };

  it('accepts a null playedAt with a scheduled time', () => {
    const parsed = MatchSchema.parse(upcoming);
    expect(parsed.playedAt).toBeNull();
    expect(parsed.scheduledAt?.toISOString()).toBe('2027-01-05T19:00:00.000Z');
  });

  it('accepts a played match with a null scheduledAt', () => {
    const parsed = MatchSchema.parse({
      ...upcoming,
      playedAt: '2026-12-01T19:00:00Z',
      scheduledAt: null,
    });
    expect(parsed.playedAt).toBeInstanceOf(Date);
    expect(parsed.scheduledAt).toBeNull();
  });
});

describe('UpsertMatchSchema category', () => {
  const base = {
    externalIds: [{ externalSystemId: 1, externalId: '1830' }],
  };

  it('accepts every known category', () => {
    for (const category of MATCH_CATEGORIES) {
      expect(UpsertMatchSchema.parse({ ...base, category }).category).toBe(
        category,
      );
    }
  });

  it('rejects an unknown category', () => {
    expect(() =>
      UpsertMatchSchema.parse({ ...base, category: 'unknown' }),
    ).toThrow();
  });

  it('leaves category undefined when the payload omits it', () => {
    expect(UpsertMatchSchema.parse(base).category).toBeUndefined();
  });
});

describe('MatchSchema category', () => {
  it('requires a category on a read model', () => {
    expect(() =>
      MatchSchema.parse({
        id: 1,
        competitionId: 2,
        teamEraIds: [],
        name: 'Final',
        playedAt: new Date('2026-06-13T00:00:00Z'),
        scheduledAt: null,
        createdAt: new Date('2026-06-13T00:00:00Z'),
      }),
    ).toThrow();
  });
});

describe('ResolveMatchOutcomesSchema', () => {
  it('defaults both hint lists to empty', () => {
    const parsed = ResolveMatchOutcomesSchema.parse({ competitionId: 7 });
    expect(parsed).toEqual({
      competitionId: 7,
      overrides: [],
      tieBreaks: [],
    });
  });

  it('accepts a null winnerTeamEraId, meaning draw', () => {
    const parsed = ResolveMatchOutcomesSchema.parse({
      competitionId: 7,
      tieBreaks: [{ matchId: 11, winnerTeamEraId: null }],
    });
    expect(parsed.tieBreaks[0]?.winnerTeamEraId).toBeNull();
  });

  it('rejects a hint with no winnerTeamEraId key at all', () => {
    expect(() =>
      ResolveMatchOutcomesSchema.parse({
        competitionId: 7,
        overrides: [{ matchId: 11 }],
      }),
    ).toThrow();
  });
});

describe('ResolveMatchOutcomesResultSchema', () => {
  it('keeps every field of the result', () => {
    const result = {
      competitionId: 7,
      resolvedMatchIds: [1, 2],
      unresolvedMatchIds: [3],
    };
    expect(ResolveMatchOutcomesResultSchema.parse(result)).toEqual(result);
  });
});
