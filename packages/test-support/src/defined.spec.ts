import { describe, expect, it } from 'vitest';

import { defined } from './defined';

describe('defined', () => {
  it('returns the value itself', () => {
    const row = { name: 'Grim' };

    expect(defined([row][0])).toBe(row);
  });

  it.each([null, 0, '', false])('accepts %j, which is a value', (value) => {
    expect(defined(value)).toBe(value);
  });

  it('throws when the value is undefined', () => {
    const rows: string[] = [];

    expect(() => defined(rows[0])).toThrow(
      'Expected a value, but got undefined.',
    );
  });
});
