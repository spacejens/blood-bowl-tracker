import type * as NodeFsPromises from 'node:fs/promises';

import type { Mock } from 'vitest';
import { vi } from 'vitest';

/**
 * Test-only helper. Do not import from production code.
 *
 * `ManualBatchLayoutService` imports `readdir` directly, so its spec replaces
 * the `node:fs/promises` module:
 *
 * ```ts
 * vi.mock('node:fs/promises', async (importOriginal) =>
 *   (await import('./readdir-mock.test-helpers.js')).fsPromisesModuleMock(
 *     await importOriginal<typeof import('node:fs/promises')>(),
 *   ),
 * );
 * ```
 *
 * The mocked `readdir` calls the mock most recently built by
 * `installReaddirMock()`, which the spec calls in its `beforeEach` and gives
 * the behaviour it needs. `resetReaddirMock()` in `afterEach` stops a test
 * from reusing the previous test's mock. Without an install `readdir` throws,
 * which the service's lenient listings turn into an empty list.
 *
 * This module must not import `node:fs/promises` at runtime: it is loaded
 * from inside the module mock's factory.
 */

type FsPromises = typeof NodeFsPromises;

/** The current test's mock; cleared by `resetReaddirMock()`. */
let installed: Mock | undefined;

function current(): Mock {
  if (installed === undefined) {
    throw new Error('installReaddirMock() must run before readdir is called');
  }
  return installed;
}

/** Builds a fresh, inert `readdir` mock and makes it the one in use. */
export function installReaddirMock(): Mock {
  installed = vi.fn();
  return installed;
}

/** Discards the current mock, so `readdir` throws until one is installed. */
export function resetReaddirMock(): void {
  installed = undefined;
}

/** The replacement module, for a spec's `vi.mock` factory: only `readdir` is replaced. */
export function fsPromisesModuleMock(actual: FsPromises): FsPromises {
  return {
    ...actual,
    readdir: ((...args: unknown[]): unknown =>
      current()(...args)) as unknown as FsPromises['readdir'],
  };
}
