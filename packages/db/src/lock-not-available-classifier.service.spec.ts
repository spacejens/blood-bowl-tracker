import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import * as db from './index';
import { LockNotAvailableClassifierService } from './lock-not-available-classifier.service';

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

describe('LockNotAvailableClassifierService', () => {
  let service: LockNotAvailableClassifierService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [LockNotAvailableClassifierService],
    }).compile();
    service = moduleRef.get(LockNotAvailableClassifierService);
  });

  it('matches a bare lock timeout', () => {
    expect(service.isLockNotAvailable(lockTimeout())).toBe(true);
  });

  it('matches a lock timeout wrapped up to three causes deep', () => {
    expect(service.isLockNotAvailable(wrap(lockTimeout(), 1))).toBe(true);
    expect(service.isLockNotAvailable(wrap(lockTimeout(), 3))).toBe(true);
  });

  it('does not look beyond three causes deep', () => {
    expect(service.isLockNotAvailable(wrap(lockTimeout(), 4))).toBe(false);
  });

  it('rejects other SQLSTATEs', () => {
    expect(
      service.isLockNotAvailable(
        Object.assign(new Error('deadlock'), { code: '40P01' }),
      ),
    ).toBe(false);
  });

  it.each([undefined, null, 'text', 55, {}, new Error('plain')])(
    'rejects the non-matching value %j',
    (value) => {
      expect(service.isLockNotAvailable(value)).toBe(false);
    },
  );

  it('is exported from the package index', () => {
    expect(db.LockNotAvailableClassifierService).toBe(
      LockNotAvailableClassifierService,
    );
  });
});
