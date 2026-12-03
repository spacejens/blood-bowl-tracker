import { describe, expect, it } from 'vitest';

import { FREE_EXTRA_SKILL_NAMES, MAX_DEDUCED } from './advancement-limits';

describe('advancement limits', () => {
  it('names Hatred and Loner as the skills only ever gained as free extras', () => {
    expect(FREE_EXTRA_SKILL_NAMES).toEqual(['Hatred', 'Loner']);
  });

  it('searches the orders of at most six new advancements', () => {
    expect(MAX_DEDUCED).toBe(6);
  });
});
