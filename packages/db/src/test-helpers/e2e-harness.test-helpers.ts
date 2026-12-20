import type { Db } from '../db.js';
import type { TestPostgresContainer } from './pg-integration-db.test-helpers.js';
import {
  closeTestDb,
  getMigratedTestDb,
  startTestPostgresContainer,
} from './pg-integration-db.test-helpers.js';

/**
 * The shared harness of every real-Postgres e2e suite (game-data,
 * game-data-queries, import-manual): one ephemeral Postgres per run, started
 * and migrated by Vitest's globalSetup, with its URL published through the
 * environment to every spec file.
 *
 * A suite's `test/global-setup.ts` re-exports `setup` and `teardown`, and its
 * `test/e2e-database.ts` re-exports what its specs connect with. Reached
 * through `@blood-bowl-tracker/db/test-helpers`; test-only and excluded from
 * coverage like the other helpers here.
 */

/**
 * Environment variable through which `setup` publishes the e2e container's
 * connection URL to every e2e spec file. Vitest's global setup runs before
 * any worker is spawned, so workers inherit it.
 */
export const TEST_DATABASE_URL_ENV = 'TEST_DATABASE_URL';

/** The e2e container's URL, or a loud failure if the global setup did not run. */
export function testDatabaseUrl(): string {
  const url = process.env[TEST_DATABASE_URL_ENV];
  if (url === undefined || url === '') {
    throw new Error(
      `${TEST_DATABASE_URL_ENV} is not set. E2E specs must be run through ` +
        'vitest.e2e.config.ts, whose globalSetup starts the container.',
    );
  }
  return url;
}

/**
 * One connection per spec file. The migrations were already applied by the
 * global setup; `getMigratedTestDb` re-checks them, which drizzle's tracking
 * table makes a no-op. Pair every call with `closeTestDb` in `afterAll`.
 */
export async function connectTestDb(): Promise<Db> {
  return await getMigratedTestDb(testDatabaseUrl());
}

/**
 * Module state is safe to hold across `setup` and `teardown`: Vitest imports
 * the global-setup module, and with it this one, once, in the main process.
 */
let container: TestPostgresContainer | undefined;

/** Vitest globalSetup: start and migrate the container, publish its URL. */
export async function setup(): Promise<void> {
  container = await startTestPostgresContainer();
  try {
    const db = await getMigratedTestDb(container.url);
    await closeTestDb(db);
  } catch (error) {
    // Best-effort cleanup: a failure here must never replace the migration
    // error above, which is the one a developer actually needs to see.
    await container.stop().catch(() => undefined);
    container = undefined;
    throw error;
  }
  process.env[TEST_DATABASE_URL_ENV] = container.url;
}

/** Vitest globalTeardown: unpublish the URL and stop the container. */
export async function teardown(): Promise<void> {
  delete process.env[TEST_DATABASE_URL_ENV];
  await container?.stop();
  container = undefined;
}
