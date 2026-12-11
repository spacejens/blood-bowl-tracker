import { describe, expect, it } from 'vitest';

import { BountyNotFoundError } from './bounty-not-found-error';

describe('BountyNotFoundError', () => {
  it('is an Error carrying its message and its own name', () => {
    const error = new BountyNotFoundError('nope');
    expect(error).toBeInstanceOf(Error);
    expect(error.message).toBe('nope');
    expect(error.name).toBe('BountyNotFoundError');
  });
});
