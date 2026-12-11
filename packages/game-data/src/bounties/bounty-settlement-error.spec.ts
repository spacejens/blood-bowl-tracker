import { describe, expect, it } from 'vitest';

import { BountySettlementError } from './bounty-settlement-error';

describe('BountySettlementError', () => {
  it('is an Error carrying its message and its own name', () => {
    const error = new BountySettlementError('nope');
    expect(error).toBeInstanceOf(Error);
    expect(error.message).toBe('nope');
    expect(error.name).toBe('BountySettlementError');
  });
});
