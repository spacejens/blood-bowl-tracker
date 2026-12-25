import { Injectable } from '@nestjs/common';

/** Postgres' SQLSTATE for `lock_not_available`, raised when `lock_timeout` expires. */
const LOCK_NOT_AVAILABLE = '55P03';

/**
 * How many `.cause` links to walk while unwrapping a caught error before
 * giving up. The loop checks the original error plus this many nested
 * `.cause` values (`<=`, not `<`).
 */
const MAX_CAUSE_UNWRAP_DEPTH = 3;

/**
 * Classifies a lock wait timing out (SQLSTATE 55P03, raised once
 * `lock_timeout` expires). Callers use it from `catch` blocks around
 * transactions, so every one classifies the same error the same way, as
 * `isUniqueViolationOn` does for unique violations.
 */
@Injectable()
export class LockNotAvailableClassifierService {
  /**
   * True when the error is a lock wait timing out. drizzle wraps driver
   * errors in a `DrizzleQueryError` that carries the driver's error, with its
   * SQLSTATE `code`, only as `.cause`, so the chain is walked, bounded
   * defensively. A bare driver error is checked directly before any
   * unwrapping.
   */
  isLockNotAvailable(error: unknown): boolean {
    let candidate: unknown = error;
    for (let depth = 0; depth <= MAX_CAUSE_UNWRAP_DEPTH; depth++) {
      const typed = candidate as
        { code?: unknown; cause?: unknown } | null | undefined;
      if (typed?.code === LOCK_NOT_AVAILABLE) {
        return true;
      }
      if (typeof typed !== 'object' || typed === null || !('cause' in typed)) {
        return false;
      }
      candidate = typed.cause;
    }
    return false;
  }
}
