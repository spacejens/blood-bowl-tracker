import { describe, expect, expectTypeOf, it } from 'vitest';

import type { BountyOutcome, SettledBountyOutcome } from './bounties';
import { BOUNTY_OUTCOMES, SETTLED_BOUNTY_OUTCOMES } from './bounties';

describe('BOUNTY_OUTCOMES', () => {
  it('lists the open state first, then the settled outcomes', () => {
    expect(BOUNTY_OUTCOMES).toEqual([
      'active',
      'claimed',
      'killed',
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
      | 'active'
      | 'claimed'
      | 'killed'
      | 'escaped_retired'
      | 'escaped_era_ended'
      | 'removed'
    >();
  });
});

describe('SETTLED_BOUNTY_OUTCOMES', () => {
  it('lists the outcomes the settlement subscriber writes', () => {
    expect(SETTLED_BOUNTY_OUTCOMES).toEqual([
      'claimed',
      'killed',
      'escaped_retired',
      'escaped_era_ended',
    ]);
  });

  it('only lists real bounty outcomes', () => {
    for (const outcome of SETTLED_BOUNTY_OUTCOMES) {
      expect(BOUNTY_OUTCOMES).toContain(outcome);
    }
  });

  it('types SettledBountyOutcome as exactly its listed values', () => {
    expectTypeOf<SettledBountyOutcome>().toEqualTypeOf<
      'claimed' | 'killed' | 'escaped_retired' | 'escaped_era_ended'
    >();
  });
});
