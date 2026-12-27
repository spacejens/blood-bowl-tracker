import { defined } from '@blood-bowl-tracker/test-support';
import type { Mock } from 'vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mock } from 'vitest-mock-extended';

import type { Db } from '../db.js';
import {
  connectTestDb,
  setup,
  teardown,
  TEST_DATABASE_URL_ENV,
  testDatabaseUrl,
} from './e2e-harness.test-helpers.js';
import type { TestPostgresContainer } from './pg-integration-db.test-helpers.js';

interface PgMocks {
  startTestPostgresContainer: Mock<() => Promise<TestPostgresContainer>>;
  getMigratedTestDb: Mock<(url: string) => Promise<Db>>;
  closeTestDb: Mock<(db: Db) => Promise<void>>;
}

const pg = vi.hoisted(() => ({ mocks: undefined as PgMocks | undefined }));

function pgMocks(): PgMocks {
  if (pg.mocks === undefined) {
    throw new Error('pg mocks not set up for this test');
  }
  return pg.mocks;
}

vi.mock('./pg-integration-db.test-helpers.js', () => ({
  startTestPostgresContainer: () => pgMocks().startTestPostgresContainer(),
  getMigratedTestDb: (url: string) => pgMocks().getMigratedTestDb(url),
  closeTestDb: (db: Db) => pgMocks().closeTestDb(db),
}));

describe('e2e harness', () => {
  let stop: Mock<() => Promise<void>>;
  let db: Db;

  beforeEach(() => {
    stop = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
    db = mock<Db>();
    pg.mocks = {
      startTestPostgresContainer: vi
        .fn<() => Promise<TestPostgresContainer>>()
        .mockResolvedValue({ url: 'postgres://test', stop }),
      getMigratedTestDb: vi
        .fn<(url: string) => Promise<Db>>()
        .mockResolvedValue(db),
      closeTestDb: vi
        .fn<(db: Db) => Promise<void>>()
        .mockResolvedValue(undefined),
    };
  });

  afterEach(async () => {
    await teardown();
    Reflect.deleteProperty(process.env, TEST_DATABASE_URL_ENV);
    pg.mocks = undefined;
  });

  describe('testDatabaseUrl', () => {
    it('returns the published URL', () => {
      process.env[TEST_DATABASE_URL_ENV] = 'postgres://published';

      expect(testDatabaseUrl()).toBe('postgres://published');
    });

    it.each([
      ['unset', undefined],
      ['empty', ''],
    ])('fails loudly when the variable is %s', (_label, value) => {
      if (value === undefined) {
        Reflect.deleteProperty(process.env, TEST_DATABASE_URL_ENV);
      } else {
        process.env[TEST_DATABASE_URL_ENV] = value;
      }

      expect(() => testDatabaseUrl()).toThrow(
        'TEST_DATABASE_URL is not set. E2E specs must be run through ' +
          'vitest.e2e.config.ts, whose globalSetup starts the container.',
      );
    });
  });

  it('connects to the published URL', async () => {
    process.env[TEST_DATABASE_URL_ENV] = 'postgres://published';

    await expect(connectTestDb()).resolves.toBe(db);
    expect(pgMocks().getMigratedTestDb).toHaveBeenCalledWith(
      'postgres://published',
    );
  });

  it('starts and migrates one container, then publishes its URL', async () => {
    let urlWhileMigrating: string | undefined = 'not recorded';
    pgMocks().getMigratedTestDb.mockImplementation(() => {
      urlWhileMigrating = process.env[TEST_DATABASE_URL_ENV];
      return Promise.resolve(db);
    });

    await setup();

    expect(pgMocks().getMigratedTestDb).toHaveBeenCalledWith('postgres://test');
    expect(pgMocks().closeTestDb).toHaveBeenCalledWith(db);
    expect(
      pgMocks().getMigratedTestDb.mock.invocationCallOrder[0],
    ).toBeLessThan(defined(pgMocks().closeTestDb.mock.invocationCallOrder[0]));
    expect(urlWhileMigrating).toBeUndefined();
    expect(process.env[TEST_DATABASE_URL_ENV]).toBe('postgres://test');
  });

  it('stops the container and rethrows the migration error when migrating fails', async () => {
    const failure = new Error('migration failed');
    pgMocks().getMigratedTestDb.mockRejectedValue(failure);
    stop.mockRejectedValue(new Error('stop failed'));

    await expect(setup()).rejects.toBe(failure);
    expect(stop).toHaveBeenCalledTimes(1);
    expect(process.env[TEST_DATABASE_URL_ENV]).toBeUndefined();
  });

  it('propagates a container start failure without migrating or publishing', async () => {
    const failure = new Error('container failed to start');
    pgMocks().startTestPostgresContainer.mockRejectedValue(failure);

    await expect(setup()).rejects.toBe(failure);
    expect(pgMocks().getMigratedTestDb).not.toHaveBeenCalled();
    expect(stop).not.toHaveBeenCalled();
    expect(process.env[TEST_DATABASE_URL_ENV]).toBeUndefined();
  });

  it('stops the container and rethrows the close error when closing the database fails', async () => {
    const failure = new Error('close failed');
    pgMocks().closeTestDb.mockRejectedValue(failure);

    await expect(setup()).rejects.toBe(failure);
    expect(stop).toHaveBeenCalledTimes(1);
    expect(process.env[TEST_DATABASE_URL_ENV]).toBeUndefined();
  });

  it('stops the container and unpublishes the URL on teardown', async () => {
    await setup();

    await teardown();

    expect(stop).toHaveBeenCalledTimes(1);
    expect(process.env[TEST_DATABASE_URL_ENV]).toBeUndefined();
  });

  it('unpublishes the URL and propagates the stop error when teardown fails, leaving the container stoppable again', async () => {
    const failure = new Error('stop failed');
    await setup();
    stop.mockRejectedValueOnce(failure);

    await expect(teardown()).rejects.toBe(failure);
    expect(process.env[TEST_DATABASE_URL_ENV]).toBeUndefined();

    await teardown();

    expect(stop).toHaveBeenCalledTimes(2);
  });

  it('tears down safely when setup never ran', async () => {
    await expect(teardown()).resolves.toBeUndefined();
    expect(stop).not.toHaveBeenCalled();
  });
});
