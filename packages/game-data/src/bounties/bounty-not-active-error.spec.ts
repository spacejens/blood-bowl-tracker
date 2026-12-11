import { describe, expect, it } from 'vitest';

import { BountyNotActiveError } from './bounty-not-active-error';

describe('BountyNotActiveError', () => {
  it('is an Error carrying its message and its own name', () => {
    const error = new BountyNotActiveError('nope');
    expect(error).toBeInstanceOf(Error);
    expect(error.message).toBe('nope');
    expect(error.name).toBe('BountyNotActiveError');
  });
});
