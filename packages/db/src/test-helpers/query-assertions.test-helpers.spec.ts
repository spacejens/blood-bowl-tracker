import { describe, expect, it, vi } from 'vitest';

import {
  and,
  eq,
  inArray,
  isPlayed,
  isUpcoming,
  matches,
  matchTeams,
  players,
  sql,
  teamEras,
} from '../index.js';
import { Column } from './drizzle.test-helpers.js';
import {
  containsCondition,
  extractAllFilterValues,
  extractFilterValues,
  extractJoinColumns,
  firstCallArg,
} from './query-assertions.test-helpers.js';

describe('query-assertions test helpers', () => {
  it('firstCallArg returns the recorded argument', () => {
    const fn = vi.fn();
    fn('a', 'b');
    expect(firstCallArg(fn)).toBe('a');
    expect(firstCallArg(fn, 0, 1)).toBe('b');
  });

  it('firstCallArg throws when the call was never made', () => {
    expect(() => firstCallArg(vi.fn())).toThrow(
      'The mock has no recorded call 0.',
    );
  });

  it('extractFilterValues recovers a single eq() literal', () => {
    // teamEras.eraId is an integer column, so drizzle stores the Param's
    // value as a number, not a string — assert the real runtime value.
    expect(extractFilterValues(eq(teamEras.eraId, 20))).toBe(20);
  });

  it('extractFilterValues recovers an inArray() list', () => {
    expect(extractFilterValues(inArray(players.name, ['a', 'b']))).toEqual([
      'a',
      'b',
    ]);
  });

  it('extractJoinColumns recovers both columns of a join condition', () => {
    const cols = extractJoinColumns(eq(teamEras.id, players.teamEraId));
    expect(cols).toHaveLength(2);
    expect(cols).toContain('team_eras.id');
    expect(cols).toContain('players.team_era_id');
  });

  it('extractJoinColumns walks an and() of two conditions', () => {
    const cols = extractJoinColumns(
      and(eq(teamEras.id, players.teamEraId), eq(teamEras.eraId, 20)),
    );
    expect(cols).toContain('team_eras.id');
    expect(cols).toContain('players.team_era_id');
  });

  it('extractAllFilterValues recovers a single eq() literal', () => {
    expect(extractAllFilterValues(eq(teamEras.eraId, 20))).toEqual([20]);
  });

  it('extractAllFilterValues recovers every value across an and() of two conditions', () => {
    // extractFilterValues would stop at the first one (the inArray list);
    // extractAllFilterValues walks the whole tree and finds both.
    const values = extractAllFilterValues(
      and(inArray(players.name, ['a', 'b']), eq(teamEras.eraId, 20)),
    );
    expect(values).toEqual(['a', 'b', 20]);
  });
});

/** A column with no table: rendering any SQL that holds it throws. */
function columnWithoutTable(): Column {
  return Object.create(Column.prototype) as Column;
}

describe('containsCondition', () => {
  it('finds a condition nested inside and(...)', () => {
    const where = and(isPlayed(matches), eq(matches.competitionId, 3));
    expect(containsCondition(where, isPlayed(matches))).toBe(true);
  });

  it('finds a condition inside a join ON clause', () => {
    const on = and(eq(matches.id, matchTeams.matchId), isPlayed(matches));
    expect(containsCondition(on, isPlayed(matches))).toBe(true);
  });

  it('does not confuse isUpcoming with isPlayed', () => {
    expect(containsCondition(isUpcoming(matches), isPlayed(matches))).toBe(
      false,
    );
  });

  it('is false for a condition without it', () => {
    expect(
      containsCondition(eq(matches.competitionId, 3), isPlayed(matches)),
    ).toBe(false);
  });

  it('is false for undefined', () => {
    expect(containsCondition(undefined, isPlayed(matches))).toBe(false);
  });

  it('finds a matching child under a parent that cannot render', () => {
    const unrenderable = sql`${columnWithoutTable()} ${isPlayed(matches)}`;
    expect(containsCondition(unrenderable, isPlayed(matches))).toBe(true);
  });

  it('is false for a parent that cannot render and has no matching child', () => {
    const unrenderable = sql`${columnWithoutTable()} ${eq(matches.id, 1)}`;
    expect(containsCondition(unrenderable, isPlayed(matches))).toBe(false);
  });
});
