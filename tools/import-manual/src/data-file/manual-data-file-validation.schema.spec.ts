import { describe, expect, it } from 'vitest';

import { ManualDataFileSchema } from './manual-data-file.schema';

const competition = (startDate: string) => ({
  competitions: [{ externalIds: [{ system: 'Name', id: 'c' }], startDate }],
});

const group = (namePattern: string) => ({
  competitionGroups: [
    {
      name: 'Group',
      league: { system: 'Name', id: 'name:l' },
      namePattern,
    },
  ],
});

describe('ManualDataFileSchema date format', () => {
  it('accepts a plain YYYY-MM-DD date', () => {
    expect(
      ManualDataFileSchema.safeParse(competition('2024-03-09')).success,
    ).toBe(true);
  });

  it('rejects a date with trailing characters after the day', () => {
    expect(
      ManualDataFileSchema.safeParse(competition('2024-03-09T00:00')).success,
    ).toBe(false);
  });

  it('rejects a date with leading characters before the year', () => {
    expect(
      ManualDataFileSchema.safeParse(competition('x2024-03-09')).success,
    ).toBe(false);
  });

  it('rejects a day no calendar has', () => {
    const result = ManualDataFileSchema.safeParse(competition('2021-02-30'));

    expect(result.error?.issues[0]?.message).toBe(
      'must be an ISO date (YYYY-MM-DD)',
    );
  });

  it('explains that the date must be an ISO date', () => {
    const result = ManualDataFileSchema.safeParse(competition('9 March'));

    expect(result.error?.issues[0]?.message).toBe(
      'must be an ISO date (YYYY-MM-DD)',
    );
  });
});

describe('ManualDataFileSchema competition group namePattern', () => {
  it('accepts a pattern that is valid in unicode mode', () => {
    expect(
      ManualDataFileSchema.safeParse(group('^Chaos\\s+Cup$')).success,
    ).toBe(true);
  });

  it('rejects a pattern that only compiles without the unicode flag', () => {
    // `\-` outside a character class is a legal identity escape without the
    // `u` flag but a syntax error with it, and TP competition import compiles
    // every pattern with `iu`.
    expect(ManualDataFileSchema.safeParse(group('Chaos\\-Cup')).success).toBe(
      false,
    );
  });

  it('explains that the pattern must be a valid regular expression', () => {
    const result = ManualDataFileSchema.safeParse(group('^Chaos (Cup'));

    expect(result.error?.issues[0]?.message).toBe(
      'namePattern must be a valid regular expression',
    );
  });
});
