import { describe, expect, expectTypeOf, it } from 'vitest';

import type { BountyOutcome } from './bounties';
import { BOUNTY_OUTCOMES } from './bounties';

describe('BOUNTY_OUTCOMES', () => {
  it('lists the open state first, then the four settled outcomes', () => {
    expect(BOUNTY_OUTCOMES).toEqual([
      'active',
      'claimed',
      'escaped_retired',
      'escaped_era_ended',
      'removed',
    ]);
  });

  it('has no duplicate values', () => {
    expect(new Set(BOUNTY_OUTCOMES).size).toBe(BOUNTY_OUTCOMES.length);
  });

  it('types BountyOutcome as exactly its listed values', () => {
    expectTypeOf<BountyOutcome>().toEqualTypeOf<
      'active' | 'claimed' | 'escaped_retired' | 'escaped_era_ended' | 'removed'
    >();
  });
});
