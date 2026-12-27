import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';

import { DEFAULT_LOCAL_DATABASE_URL } from '@blood-bowl-tracker/dev-workflow-shared';
import { Test } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { BackupEnv } from './backup-config.service';
import {
  BACKUP_CONFIG_PATH,
  BACKUP_ENV,
  BackupConfigService,
  DEFAULT_BACKUP_CONFIG_PATH,
} from './backup-config.service';

const FULL_FILE = `{
  storage: {
    endpoint: 'https://file.r2.cloudflarestorage.com',
    bucket: 'file-bucket',
    accessKeyId: 'FILE_KEY',
    secretAccessKey: 'FILE_SECRET',
  },
  database: { url: 'postgresql://file:pw@host/db' },
  retentionDays: 14,
}`;

describe('BackupConfigService', () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'backup-config-'));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  async function makeService(
    options: { file?: string; env?: BackupEnv } = {},
  ): Promise<BackupConfigService> {
    const path = join(dir, 'backup-cli-config.json5');
    if (options.file !== undefined) {
      writeFileSync(path, options.file, 'utf8');
    }
    const moduleRef = await Test.createTestingModule({
      providers: [
        BackupConfigService,
        { provide: BACKUP_CONFIG_PATH, useValue: path },
        { provide: BACKUP_ENV, useValue: options.env ?? {} },
      ],
    }).compile();
    return moduleRef.get(BackupConfigService);
  }

  it('resolves the default config file in the package root', () => {
    expect(basename(DEFAULT_BACKUP_CONFIG_PATH)).toBe(
      'backup-cli-config.json5',
    );
    expect(basename(dirname(DEFAULT_BACKUP_CONFIG_PATH))).toBe('backup-cli');
    expect(
      existsSync(
        join(
          dirname(DEFAULT_BACKUP_CONFIG_PATH),
          'backup-cli-config.example.json5',
        ),
      ),
    ).toBe(true);
  });

  it('reads storage settings from the config file', async () => {
    const service = await makeService({ file: FULL_FILE });

    expect(service.getStorageSettings()).toEqual({
      endpoint: 'https://file.r2.cloudflarestorage.com',
      bucket: 'file-bucket',
      accessKeyId: 'FILE_KEY',
      secretAccessKey: 'FILE_SECRET',
    });
  });

  it('lets non-empty environment variables override the file', async () => {
    const service = await makeService({
      file: FULL_FILE,
      env: {
        BACKUP_STORAGE_ENDPOINT: 'https://env.r2.cloudflarestorage.com',
        BACKUP_STORAGE_BUCKET: 'env-bucket',
        BACKUP_STORAGE_ACCESS_KEY_ID: 'ENV_KEY',
        BACKUP_STORAGE_SECRET_ACCESS_KEY: 'ENV_SECRET',
        DATABASE_URL: 'postgres://env:pw@host/db',
        BACKUP_RETENTION_DAYS: '7',
      },
    });

    expect(service.getStorageSettings()).toEqual({
      endpoint: 'https://env.r2.cloudflarestorage.com',
      bucket: 'env-bucket',
      accessKeyId: 'ENV_KEY',
      secretAccessKey: 'ENV_SECRET',
    });
    expect(service.getDatabaseUrl()).toBe('postgres://env:pw@host/db');
    expect(service.getRetentionDays()).toBe(7);
  });

  it('falls back to the file when an environment variable is empty', async () => {
    const service = await makeService({
      file: FULL_FILE,
      env: { BACKUP_STORAGE_BUCKET: '' },
    });

    expect(service.getStorageSettings().bucket).toBe('file-bucket');
  });

  it('works from environment variables alone when the file is absent', async () => {
    const service = await makeService({
      env: {
        BACKUP_STORAGE_ENDPOINT: 'https://env.r2.cloudflarestorage.com',
        BACKUP_STORAGE_BUCKET: 'env-bucket',
        BACKUP_STORAGE_ACCESS_KEY_ID: 'ENV_KEY',
        BACKUP_STORAGE_SECRET_ACCESS_KEY: 'ENV_SECRET',
      },
    });

    expect(service.getStorageSettings().bucket).toBe('env-bucket');
  });

  it('names the setting and its environment variable when a storage setting is missing', async () => {
    const service = await makeService({ file: '{ storage: {} }' });

    expect(() => service.getStorageSettings()).toThrow(
      /storage\.endpoint is not set: set BACKUP_STORAGE_ENDPOINT or storage\.endpoint in backup-cli-config\.json5/v,
    );
  });

  it('reads the database url from the file', async () => {
    const service = await makeService({ file: FULL_FILE });

    expect(service.getDatabaseUrl()).toBe('postgresql://file:pw@host/db');
  });

  it('rejects a database url that is not a postgres connection string, without echoing it', async () => {
    const service = await makeService({
      env: { DATABASE_URL: 'mysql://secret-value' },
    });

    expect(() => service.getDatabaseUrl()).toThrow(
      'database.url (DATABASE_URL) is not a postgres:// or postgresql:// connection string.',
    );
    expect(() => service.getDatabaseUrl()).not.toThrow(/secret-value/v);
  });

  it('rejects a database url that only contains a postgres scheme later on', async () => {
    const service = await makeService({
      env: { DATABASE_URL: 'mysql://x?next=postgres://host/db' },
    });

    expect(() => service.getDatabaseUrl()).toThrow(
      'database.url (DATABASE_URL) is not a postgres:// or postgresql:// connection string.',
    );
  });

  it('names the database setting when it is missing', async () => {
    const service = await makeService({ file: '{}' });

    expect(() => service.getDatabaseUrl()).toThrow(
      'database.url is not set: set DATABASE_URL or database.url in backup-cli-config.json5.',
    );
  });

  it('defaults the retention window to 30 days', async () => {
    const service = await makeService({ file: '{}' });

    expect(service.getRetentionDays()).toBe(30);
  });

  it('reads the retention window from the file', async () => {
    const service = await makeService({ file: FULL_FILE });

    expect(service.getRetentionDays()).toBe(14);
  });

  it.each([['0'], ['-3'], ['abc'], ['1.5']])(
    'rejects a non-positive-integer retention window %s',
    async (value) => {
      const service = await makeService({
        env: { BACKUP_RETENTION_DAYS: value },
      });

      expect(() => service.getRetentionDays()).toThrow(
        /retentionDays .* must be a positive integer/v,
      );
    },
  );

  it('defaults the local database to the docker-compose database when the file is absent', async () => {
    const service = await makeService();

    expect(service.getLocalDatabaseUrl()).toBe(
      'postgres://blood_bowl:blood_bowl@localhost:5433/blood_bowl',
    );
    expect(DEFAULT_LOCAL_DATABASE_URL).toBe(
      'postgres://blood_bowl:blood_bowl@localhost:5433/blood_bowl',
    );
  });

  it('defaults the local database when the file does not set it', async () => {
    const service = await makeService({ file: FULL_FILE });

    expect(service.getLocalDatabaseUrl()).toBe(DEFAULT_LOCAL_DATABASE_URL);
  });

  it('reads the local database url from the file', async () => {
    const service = await makeService({
      file: "{ localDatabase: { url: 'postgres://me@localhost:5432/scratch' } }",
    });

    expect(service.getLocalDatabaseUrl()).toBe(
      'postgres://me@localhost:5432/scratch',
    );
  });

  it('lets LOCAL_DATABASE_URL override the file', async () => {
    const service = await makeService({
      file: "{ localDatabase: { url: 'postgres://me@localhost:5432/scratch' } }",
      env: { LOCAL_DATABASE_URL: 'postgres://ci@127.0.0.1:5432/ci' },
    });

    expect(service.getLocalDatabaseUrl()).toBe(
      'postgres://ci@127.0.0.1:5432/ci',
    );
  });

  it('does not take the restore target from DATABASE_URL', async () => {
    const service = await makeService({
      env: { DATABASE_URL: 'postgres://prod@remote.example/db' },
    });

    expect(service.getLocalDatabaseUrl()).toBe(DEFAULT_LOCAL_DATABASE_URL);
  });

  it('falls back to the default when LOCAL_DATABASE_URL is empty', async () => {
    const service = await makeService({
      env: { LOCAL_DATABASE_URL: '' },
    });

    expect(service.getLocalDatabaseUrl()).toBe(DEFAULT_LOCAL_DATABASE_URL);
  });

  it.each([["''"], ['5']])(
    'rejects a local database url in the file that is not a non-empty string: %s',
    async (value) => {
      const service = await makeService({
        file: `{ localDatabase: { url: ${value} } }`,
      });

      expect(() => service.getLocalDatabaseUrl()).toThrow(
        'localDatabase.url in backup-cli-config.json5 (or LOCAL_DATABASE_URL) must be a non-empty string.',
      );
    },
  );

  it('defaults the maximum backup age to 36 hours', async () => {
    const service = await makeService({ file: '{}' });

    expect(service.getMaxAgeHours()).toBe(36);
  });

  it('defaults the maximum backup age when the file is absent', async () => {
    const service = await makeService();

    expect(service.getMaxAgeHours()).toBe(36);
  });

  it('reads the maximum backup age from the file', async () => {
    const service = await makeService({ file: '{ maxAgeHours: 48 }' });

    expect(service.getMaxAgeHours()).toBe(48);
  });

  it('lets BACKUP_MAX_AGE_HOURS override the file', async () => {
    const service = await makeService({
      file: '{ maxAgeHours: 48 }',
      env: { BACKUP_MAX_AGE_HOURS: '12' },
    });

    expect(service.getMaxAgeHours()).toBe(12);
  });

  it('falls back to the file when BACKUP_MAX_AGE_HOURS is empty', async () => {
    const service = await makeService({
      file: '{ maxAgeHours: 48 }',
      env: { BACKUP_MAX_AGE_HOURS: '' },
    });

    expect(service.getMaxAgeHours()).toBe(48);
  });

  it.each([['0'], ['-3'], ['abc'], ['1.5']])(
    'rejects a non-positive-integer maximum backup age %s',
    async (value) => {
      const service = await makeService({
        env: { BACKUP_MAX_AGE_HOURS: value },
      });

      expect(() => service.getMaxAgeHours()).toThrow(
        /maxAgeHours .* must be a positive integer/v,
      );
    },
  );

  it('rejects a maximum backup age in the file that is not a number', async () => {
    const service = await makeService({ file: "{ maxAgeHours: '36' }" });

    expect(() => service.getMaxAgeHours()).toThrow(
      'maxAgeHours in backup-cli-config.json5 (or BACKUP_MAX_AGE_HOURS) must be a positive integer.',
    );
  });

  it('defaults the weekly and monthly retention tiers to 8 weeks and 12 months', async () => {
    const service = await makeService({ file: '{}' });

    expect(service.getRetentionWeeks()).toBe(8);
    expect(service.getRetentionMonths()).toBe(12);
  });

  it('defaults the weekly and monthly retention tiers when the file is absent', async () => {
    const service = await makeService();

    expect(service.getRetentionWeeks()).toBe(8);
    expect(service.getRetentionMonths()).toBe(12);
  });

  it('reads the weekly and monthly retention tiers from the file', async () => {
    const service = await makeService({
      file: '{ retentionWeeks: 4, retentionMonths: 6 }',
    });

    expect(service.getRetentionWeeks()).toBe(4);
    expect(service.getRetentionMonths()).toBe(6);
  });

  it('lets BACKUP_RETENTION_WEEKS and BACKUP_RETENTION_MONTHS override the file', async () => {
    const service = await makeService({
      file: '{ retentionWeeks: 4, retentionMonths: 6 }',
      env: { BACKUP_RETENTION_WEEKS: '2', BACKUP_RETENTION_MONTHS: '3' },
    });

    expect(service.getRetentionWeeks()).toBe(2);
    expect(service.getRetentionMonths()).toBe(3);
  });

  it('falls back to the file when the tier environment variables are empty', async () => {
    const service = await makeService({
      file: '{ retentionWeeks: 4, retentionMonths: 6 }',
      env: { BACKUP_RETENTION_WEEKS: '', BACKUP_RETENTION_MONTHS: '' },
    });

    expect(service.getRetentionWeeks()).toBe(4);
    expect(service.getRetentionMonths()).toBe(6);
  });

  it('accepts 0 to disable a tier', async () => {
    const service = await makeService({
      env: { BACKUP_RETENTION_WEEKS: '0', BACKUP_RETENTION_MONTHS: '0' },
    });

    expect(service.getRetentionWeeks()).toBe(0);
    expect(service.getRetentionMonths()).toBe(0);
  });

  it.each([['-1'], ['abc'], ['1.5'], [' '], ['\t']])(
    'rejects a weekly tier that is not a non-negative integer: %j',
    async (value) => {
      const service = await makeService({
        env: { BACKUP_RETENTION_WEEKS: value },
      });

      expect(() => service.getRetentionWeeks()).toThrow(
        /retentionWeeks .* must be a non-negative integer/v,
      );
    },
  );

  it.each([['-1'], ['abc'], ['1.5'], [' '], ['\t']])(
    'rejects a monthly tier that is not a non-negative integer: %j',
    async (value) => {
      const service = await makeService({
        env: { BACKUP_RETENTION_MONTHS: value },
      });

      expect(() => service.getRetentionMonths()).toThrow(
        /retentionMonths .* must be a non-negative integer/v,
      );
    },
  );

  it('accepts 0 in the file to disable a tier', async () => {
    const service = await makeService({
      file: '{ retentionWeeks: 0, retentionMonths: 0 }',
    });

    expect(service.getRetentionWeeks()).toBe(0);
    expect(service.getRetentionMonths()).toBe(0);
  });

  it('rejects a negative weekly tier in the file', async () => {
    const service = await makeService({ file: '{ retentionWeeks: -1 }' });

    expect(() => service.getRetentionWeeks()).toThrow(
      /retentionWeeks .* must be a non-negative integer/v,
    );
  });

  it('rejects a negative monthly tier in the file', async () => {
    const service = await makeService({ file: '{ retentionMonths: -1 }' });

    expect(() => service.getRetentionMonths()).toThrow(
      /retentionMonths .* must be a non-negative integer/v,
    );
  });

  it('rejects a monthly tier in the file that is not a number', async () => {
    const service = await makeService({ file: "{ retentionMonths: '12' }" });

    expect(() => service.getRetentionMonths()).toThrow(
      'retentionMonths in backup-cli-config.json5 (or BACKUP_RETENTION_MONTHS) must be a non-negative integer.',
    );
  });
});
