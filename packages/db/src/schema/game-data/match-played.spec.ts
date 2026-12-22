import { alias, PgDialect } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';

import { renderSql } from '../../test-helpers/schema-assertions.test-helpers.js';
import { isPlayed, isUnplayed, isUpcoming, playedAtOf } from './match-played';
import { matches } from './matches';

describe('isPlayed', () => {
  it('selects matches that have a played time', () => {
    expect(renderSql(matches, isPlayed(matches))).toBe(
      '("played_at" is not null)',
    );
  });

  it('works on an alias of the table', () => {
    const earlier = alias(matches, 'earlier');
    expect(new PgDialect().sqlToQuery(isPlayed(earlier)).sql).toBe(
      '("earlier"."played_at" is not null)',
    );
  });
});

describe('isUpcoming', () => {
  it('selects matches with no played time that are not removed', () => {
    expect(renderSql(matches, isUpcoming(matches))).toBe(
      '("played_at" is null and not "removed")',
    );
  });

  it('works on an alias of the table', () => {
    const later = alias(matches, 'later');
    expect(new PgDialect().sqlToQuery(isUpcoming(later)).sql).toBe(
      '("later"."played_at" is null and not "later"."removed")',
    );
  });
});

describe('isUnplayed', () => {
  it('selects every match with no played time, removed or not', () => {
    expect(renderSql(matches, isUnplayed(matches))).toBe(
      '("played_at" is null)',
    );
  });
});

describe('playedAtOf', () => {
  it('renders the played_at column', () => {
    expect(renderSql(matches, playedAtOf(matches))).toBe('"played_at"');
  });

  it("decodes the value with the column's own timestamp mapping", () => {
    const { decoder } = playedAtOf(matches) as unknown as { decoder: unknown };
    expect(decoder).toBe(matches.playedAt);
  });
});
