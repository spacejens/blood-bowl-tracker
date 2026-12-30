import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import type { DatabaseTimeoutService } from './database-timeout.service';

/**
 * Test-only helpers for `DatabaseTimeoutService` consumers.
 * Do not import from production code.
 */

/**
 * A `DatabaseTimeoutService` mock whose `run` and `runOrThrow` mirror the real
 * happy path: resolve with `work`, ignore the other arguments. Individual tests
 * that need the timeout branch override this per-call with
 * `stubDatabaseTimeoutOnce` (or `stubDatabaseTimeout` for every call), or with
 * `stubDatabaseTimeoutRejectionOnce` for `runOrThrow`.
 */
export function mockDatabaseTimeout(): MockProxy<DatabaseTimeoutService> {
  const databaseTimeout = mock<DatabaseTimeoutService>();
  databaseTimeout.run.mockImplementation(async (work) => work);
  databaseTimeout.runOrThrow.mockImplementation(async (work) => work);
  return databaseTimeout;
}

/**
 * Make the next `run()` call "time out": resolve with the caller's own
 * `fallback` argument, exactly like the real `run` does when its race is won
 * by the timeout. Faithful to the real contract rather than hardcoding a
 * sentinel, so a test also verifies the consumer passed the right fallback.
 */
export function stubDatabaseTimeoutOnce(
  databaseTimeout: MockProxy<DatabaseTimeoutService>,
): void {
  databaseTimeout.run.mockImplementationOnce(
    async (_work, fallback) => fallback,
  );
}

/**
 * Make every subsequent `run()` call "time out": resolve with the caller's
 * own `fallback` argument. Used when a test never expects the pass-through
 * path to run again for the rest of the case.
 */
export function stubDatabaseTimeout(
  databaseTimeout: MockProxy<DatabaseTimeoutService>,
): void {
  databaseTimeout.run.mockImplementation(async (_work, fallback) => fallback);
}

/** Make the next `runOrThrow()` call "time out": reject. */
export function stubDatabaseTimeoutRejectionOnce(
  databaseTimeout: MockProxy<DatabaseTimeoutService>,
): void {
  databaseTimeout.runOrThrow.mockRejectedValueOnce(
    new Error('Timed out reading the database'),
  );
}
