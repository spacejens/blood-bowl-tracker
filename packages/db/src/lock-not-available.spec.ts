import { describe, expect, it } from 'vitest';

import * as db from './index';
import { isLockNotAvailable } from './lock-not-available';

/** The `postgres` driver's error shape for an expired `lock_timeout`. */
function lockTimeout(): Error {
  return Object.assign(new Error('canceling statement due to lock timeout'), {
    code: '55P03',
  });
}

/** Wraps `inner` in `levels` nested `.cause` links, like DrizzleQueryError. */
function wrap(inner: unknown, levels: number): unknown {
  let current = inner;
  for (let level = 0; level < levels; level++) {
    current = Object.assign(new Error(`wrapper ${level}`), { cause: current });
  }
  return current;
}

describe('isLockNotAvailable', () => {
  it('matches a bare lock timeout', () => {
    expect(isLockNotAvailable(lockTimeout())).toBe(true);
  });

  it('matches a lock timeout wrapped up to three causes deep', () => {
    expect(isLockNotAvailable(wrap(lockTimeout(), 1))).toBe(true);
    expect(isLockNotAvailable(wrap(lockTimeout(), 3))).toBe(true);
  });

  it('does not look beyond three causes deep', () => {
    expect(isLockNotAvailable(wrap(lockTimeout(), 4))).toBe(false);
  });

  it('rejects other SQLSTATEs', () => {
    expect(
      isLockNotAvailable(
        Object.assign(new Error('deadlock'), { code: '40P01' }),
      ),
    ).toBe(false);
  });

  it.each([undefined, null, 'text', 55, {}, new Error('plain')])(
    'rejects the non-matching value %j',
    (value) => {
      expect(isLockNotAvailable(value)).toBe(false);
    },
  );

  it('is exported from the package index', () => {
    expect(db.isLockNotAvailable).toBe(isLockNotAvailable);
  });
});
