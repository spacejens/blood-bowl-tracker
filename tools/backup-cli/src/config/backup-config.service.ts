import { join } from 'node:path';

import { createConfigLoaderServiceBase } from '@blood-bowl-tracker/config-loader';
import { DEFAULT_LOCAL_DATABASE_URL } from '@blood-bowl-tracker/dev-workflow-shared';
import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';

/** DI token carrying the absolute path to the JSON5 config file. */
export const BACKUP_CONFIG_PATH = Symbol('BACKUP_CONFIG_PATH');

/** DI token carrying the environment the settings may be overridden from. */
export const BACKUP_ENV = Symbol('BACKUP_ENV');

/** File name this tool's config lives in, named in every error about it. */
const CONFIG_FILE_NAME = 'backup-cli-config.json5';

/**
 * `tools/backup-cli/backup-cli-config.json5`, resolved from this file's own
 * location (two levels below the package root in both `src/` and `dist/`)
 * rather than the working directory: the workflow runs the CLI from the repo
 * root, developers from anywhere.
 */
export const DEFAULT_BACKUP_CONFIG_PATH = join(
  __dirname,
  '..',
  '..',
  CONFIG_FILE_NAME,
);

const DEFAULT_RETENTION_DAYS = 30;

/** Calendar weeks whose last backup `prune` keeps beyond the daily window. */
const DEFAULT_RETENTION_WEEKS = 8;

/** Calendar months whose last backup `prune` keeps beyond the daily window. */
const DEFAULT_RETENTION_MONTHS = 12;

/** The daily backup's interval plus one missed or delayed run of slack. */
const DEFAULT_MAX_AGE_HOURS = 36;

export type BackupEnv = Readonly<Record<string, string | undefined>>;

/** Everything needed to reach the backup bucket. */
export interface StorageSettings {
  readonly endpoint: string;
  readonly bucket: string;
  readonly accessKeyId: string;
  readonly secretAccessKey: string;
}

/** One required string setting: where it lives in the file, and its env var. */
interface StringSetting {
  readonly group: string;
  readonly key: string;
  readonly envVar: string;
}

/** One optional top-level integer setting: its env var, default and floor. */
interface IntegerSetting {
  readonly key: string;
  readonly envVar: string;
  readonly defaultValue: number;
  /** 1 for a positive integer, 0 for a non-negative one. */
  readonly minimum: 0 | 1;
}

/**
 * Total by design: an absent or non-object group yields `{}`, so each getter
 * raises its own per-field error.
 */
const groupSchema = z.looseObject({}).catch({});
const nonEmptyStringSchema = z.string().min(1);

/**
 * backup-cli's settings. Each comes from a non-empty environment variable
 * when set (how CI supplies them, with no file), else from the gitignored
 * JSON5 file. Validation is lazy and per-field, so `list` never fails over a
 * missing database url only `create` needs. Errors name the setting and its
 * env var, never a value.
 */
@Injectable()
export class BackupConfigService extends createConfigLoaderServiceBase({
  pathToken: BACKUP_CONFIG_PATH,
  schema: z.looseObject({}),
}) {
  constructor(
    @Inject(BACKUP_CONFIG_PATH) filePath: string,
    @Inject(BACKUP_ENV) private readonly env: BackupEnv,
  ) {
    super(filePath);
  }

  /** Connection string of the database `create` dumps. */
  getDatabaseUrl(): string {
    const url = this.requiredString({
      group: 'database',
      key: 'url',
      envVar: 'DATABASE_URL',
    });
    if (!/^postgres(ql)?:\/\//.test(url)) {
      throw new Error(
        'database.url (DATABASE_URL) is not a postgres:// or ' +
          'postgresql:// connection string.',
      );
    }
    return url;
  }

  /**
   * Connection string of the local database `restore` replaces. Optional:
   * defaults to the docker-compose database. Whether it is really local is
   * `LocalDatabaseGuardService`'s check, not this getter's.
   */
  getLocalDatabaseUrl(): string {
    const fromEnv = this.envValue('LOCAL_DATABASE_URL');
    if (fromEnv !== undefined) {
      return fromEnv;
    }
    const raw = groupSchema.parse(this.get<unknown>('localDatabase')).url;
    if (raw === undefined) {
      return DEFAULT_LOCAL_DATABASE_URL;
    }
    const parsed = nonEmptyStringSchema.safeParse(raw);
    if (!parsed.success) {
      throw new Error(
        `localDatabase.url in ${CONFIG_FILE_NAME} (or LOCAL_DATABASE_URL) ` +
          'must be a non-empty string.',
      );
    }
    return parsed.data;
  }

  getStorageSettings(): StorageSettings {
    return {
      endpoint: this.requiredString({
        group: 'storage',
        key: 'endpoint',
        envVar: 'BACKUP_STORAGE_ENDPOINT',
      }),
      bucket: this.requiredString({
        group: 'storage',
        key: 'bucket',
        envVar: 'BACKUP_STORAGE_BUCKET',
      }),
      accessKeyId: this.requiredString({
        group: 'storage',
        key: 'accessKeyId',
        envVar: 'BACKUP_STORAGE_ACCESS_KEY_ID',
      }),
      secretAccessKey: this.requiredString({
        group: 'storage',
        key: 'secretAccessKey',
        envVar: 'BACKUP_STORAGE_SECRET_ACCESS_KEY',
      }),
    };
  }

  /** How many days `prune` keeps backups for. */
  getRetentionDays(): number {
    return this.optionalInteger({
      key: 'retentionDays',
      envVar: 'BACKUP_RETENTION_DAYS',
      defaultValue: DEFAULT_RETENTION_DAYS,
      minimum: 1,
    });
  }

  /**
   * How many recent calendar weeks `prune` keeps each week's last backup
   * for, beyond the daily window. 0 disables the tier.
   */
  getRetentionWeeks(): number {
    return this.optionalInteger({
      key: 'retentionWeeks',
      envVar: 'BACKUP_RETENTION_WEEKS',
      defaultValue: DEFAULT_RETENTION_WEEKS,
      minimum: 0,
    });
  }

  /**
   * How many recent calendar months `prune` keeps each month's last backup
   * for, beyond the daily window. 0 disables the tier.
   */
  getRetentionMonths(): number {
    return this.optionalInteger({
      key: 'retentionMonths',
      envVar: 'BACKUP_RETENTION_MONTHS',
      defaultValue: DEFAULT_RETENTION_MONTHS,
      minimum: 0,
    });
  }

  /** How old, in hours, the newest backup may be before `check-freshness` fails. */
  getMaxAgeHours(): number {
    return this.optionalInteger({
      key: 'maxAgeHours',
      envVar: 'BACKUP_MAX_AGE_HOURS',
      defaultValue: DEFAULT_MAX_AGE_HOURS,
      minimum: 1,
    });
  }

  private optionalInteger(setting: IntegerSetting): number {
    const fromEnv = this.envValue(setting.envVar);
    const raw =
      fromEnv === undefined
        ? this.get<unknown>(setting.key)
        : this.numberFromEnv(fromEnv);
    if (raw === undefined) {
      return setting.defaultValue;
    }
    const parsed = z.number().int().min(setting.minimum).safeParse(raw);
    if (!parsed.success) {
      const kind =
        setting.minimum === 1 ? 'a positive integer' : 'a non-negative integer';
      throw new Error(
        `${setting.key} in ${CONFIG_FILE_NAME} (or ${setting.envVar}) ` +
          `must be ${kind}.`,
      );
    }
    return parsed.data;
  }

  /**
   * `Number('  ')` is 0, which would silently turn a whitespace-only override
   * into a valid zero, so a blank value is NaN and fails validation instead.
   */
  private numberFromEnv(value: string): number {
    return value.trim() === '' ? Number.NaN : Number(value);
  }

  private requiredString(setting: StringSetting): string {
    const fromEnv = this.envValue(setting.envVar);
    if (fromEnv !== undefined) {
      return fromEnv;
    }
    const group = groupSchema.parse(this.get<unknown>(setting.group));
    const fromFile = nonEmptyStringSchema.safeParse(group[setting.key]);
    if (fromFile.success) {
      return fromFile.data;
    }
    const name = `${setting.group}.${setting.key}`;
    throw new Error(
      `${name} is not set: set ${setting.envVar} or ${name} in ${CONFIG_FILE_NAME}.`,
    );
  }

  private envValue(name: string): string | undefined {
    const value = this.env[name];
    return value === undefined || value === '' ? undefined : value;
  }
}
