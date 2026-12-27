import {
  DatabaseUrlRedactorService,
  ProductionEnvFileService,
} from '@blood-bowl-tracker/production-access';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { PgArchiveService } from '../archive/pg-archive.service';
import { DownloadBackupService } from '../download-backup/download-backup.service';
import { LocalMigrationsService } from '../migrations/local-migrations.service';
import { TempDirService } from '../temp-dir/temp-dir.service';
import { KEY_TABLES } from '../verify-backup/key-tables';
import { RestoredDatabaseQueryService } from '../verify-backup/restored-database-query.service';
import { BackupInspectionService } from './backup-inspection.service';
import { ProductionRestoreService } from './production-restore.service';
import type { RestoreProductionRequest } from './restore-production.service';
import {
  RESTORE_PRODUCTION_CONFIRMATION,
  RestoreProductionService,
} from './restore-production.service';

const PRODUCTION = 'postgresql://owner:hunter2@ep-x.neon.tech/neondb';
const MASKED = 'postgresql://owner:<password>@ep-x.neon.tech/neondb';
const KEY = 'production/2026-10-14T03-17-00.000Z.dump';
const WORK_DIR = '/tmp/backup-cli-restore-production-abc123';
const DUMP_PATH = `${WORK_DIR}/backup.dump`;
const SCRIPT_PATH = `${WORK_DIR}/restore.sql`;
const LOCAL = ['0001_a', '0002_b', '0003_c'];
const BACKUP_COUNTS = {
  coaches: 3,
  teams: 5,
  players: 70,
  matches: 9,
  competitions: 2,
};
const PRODUCTION_COUNTS = {
  coaches: 4,
  teams: 6,
  players: 80,
  matches: 12,
  competitions: 2,
};
const REAL: RestoreProductionRequest = {
  key: KEY,
  dryRun: false,
  confirm: RESTORE_PRODUCTION_CONFIRMATION,
};

describe('RestoreProductionService', () => {
  let service: RestoreProductionService;
  let productionEnvFile: MockProxy<ProductionEnvFileService>;
  let redactor: MockProxy<DatabaseUrlRedactorService>;
  let localMigrations: MockProxy<LocalMigrationsService>;
  let tempDir: MockProxy<TempDirService>;
  let download: MockProxy<DownloadBackupService>;
  let inspection: MockProxy<BackupInspectionService>;
  let query: MockProxy<RestoredDatabaseQueryService>;
  let archive: MockProxy<PgArchiveService>;
  let productionRestore: MockProxy<ProductionRestoreService>;

  beforeEach(async () => {
    productionEnvFile = mock<ProductionEnvFileService>();
    redactor = mock<DatabaseUrlRedactorService>();
    localMigrations = mock<LocalMigrationsService>();
    tempDir = mock<TempDirService>();
    download = mock<DownloadBackupService>();
    inspection = mock<BackupInspectionService>();
    query = mock<RestoredDatabaseQueryService>();
    archive = mock<PgArchiveService>();
    productionRestore = mock<ProductionRestoreService>();

    productionEnvFile.readDatabaseUrl.mockResolvedValue(PRODUCTION);
    redactor.mask.mockReturnValue(MASKED);
    localMigrations.list.mockReturnValue(LOCAL);
    // Canned pass-through: hands the work a fixed directory. Creating and
    // removing it is TempDirService's own, separately tested, job.
    tempDir.run.mockImplementation((_prefix, work) => work(WORK_DIR));
    download.run.mockImplementation((request) =>
      Promise.resolve({
        key: request.key ?? KEY,
        path: request.destinationPath,
        sizeBytes: 5,
      }),
    );
    inspection.inspect.mockResolvedValue({
      migrations: ['0001_a', '0002_b'],
      tableRowCounts: BACKUP_COUNTS,
    });
    query.existingKeyTables.mockResolvedValue([...KEY_TABLES]);
    query.keyTableRowCounts
      .mockResolvedValueOnce(PRODUCTION_COUNTS)
      .mockResolvedValueOnce(BACKUP_COUNTS);
    query.appliedMigrations.mockResolvedValue(['0001_a', '0002_b']);

    const moduleRef = await Test.createTestingModule({
      providers: [
        RestoreProductionService,
        { provide: ProductionEnvFileService, useValue: productionEnvFile },
        { provide: DatabaseUrlRedactorService, useValue: redactor },
        { provide: LocalMigrationsService, useValue: localMigrations },
        { provide: TempDirService, useValue: tempDir },
        { provide: DownloadBackupService, useValue: download },
        { provide: BackupInspectionService, useValue: inspection },
        { provide: RestoredDatabaseQueryService, useValue: query },
        { provide: PgArchiveService, useValue: archive },
        { provide: ProductionRestoreService, useValue: productionRestore },
      ],
    }).compile();
    service = moduleRef.get(RestoreProductionService);
  });

  async function failure(request: RestoreProductionRequest): Promise<Error> {
    return service.run(request).then(
      () => {
        throw new Error('expected run() to fail');
      },
      (e: unknown) => e as Error,
    );
  }

  it.each([
    ['no confirmation', { key: KEY, dryRun: false }],
    ['the wrong phrase', { key: KEY, dryRun: false, confirm: 'yes' }],
    [
      'the phrase in another case',
      { key: KEY, dryRun: false, confirm: 'Blood-Bowl-Tracker-Discord-Bot' },
    ],
  ])(
    'refuses a real run with %s, before reading anything',
    async (_label, request: RestoreProductionRequest) => {
      const error = await failure(request);

      expect(error.message).toBe(
        'Refusing to restore into production without ' +
          `--confirm ${RESTORE_PRODUCTION_CONFIRMATION}; nothing was ` +
          'downloaded or changed. Use --dry-run to rehearse.',
      );
      expect(productionEnvFile.readDatabaseUrl).not.toHaveBeenCalled();
      expect(download.run).not.toHaveBeenCalled();
    },
  );

  it('refuses a confirmed real run without an explicit key, before reading anything', async () => {
    const error = await failure({
      dryRun: false,
      confirm: RESTORE_PRODUCTION_CONFIRMATION,
    });

    expect(error.message).toBe(
      'Refusing to restore into production without an explicit backup key; ' +
        'a real restore never defaults to the newest backup. Nothing was ' +
        'downloaded or changed.',
    );
    expect(productionEnvFile.readDatabaseUrl).not.toHaveBeenCalled();
    expect(download.run).not.toHaveBeenCalled();
  });

  it('treats a dry run given a wrong confirmation phrase as a dry run, writing nothing', async () => {
    await expect(
      service.run({ dryRun: true, confirm: 'yes' }),
    ).resolves.toMatchObject({ mode: 'dry-run', key: KEY });
    expect(archive.writeRestoreScript).not.toHaveBeenCalled();
    expect(productionRestore.restore).not.toHaveBeenCalled();
  });

  it('dry run reports the backup beside production and writes nothing', async () => {
    await expect(service.run({ dryRun: true })).resolves.toEqual({
      mode: 'dry-run',
      key: KEY,
      backup: { migrations: 2, tableRowCounts: BACKUP_COUNTS },
      production: { tableRowCounts: PRODUCTION_COUNTS },
    });
    expect(inspection.inspect).toHaveBeenCalledWith({
      dumpPath: DUMP_PATH,
      workDir: WORK_DIR,
      localMigrations: LOCAL,
    });
    expect(query.existingKeyTables).toHaveBeenCalledWith(PRODUCTION);
    expect(query.keyTableRowCounts).toHaveBeenCalledWith(
      PRODUCTION,
      KEY_TABLES,
    );
    expect(archive.writeRestoreScript).not.toHaveBeenCalled();
    expect(productionRestore.restore).not.toHaveBeenCalled();
  });

  it('restores the given backup into production and reports what came back', async () => {
    await expect(service.run(REAL)).resolves.toEqual({
      mode: 'restored',
      key: KEY,
      restoredMigrations: 2,
      tableRowCounts: BACKUP_COUNTS,
      previousTableRowCounts: PRODUCTION_COUNTS,
    });
    expect(tempDir.run).toHaveBeenCalledWith(
      'backup-cli-restore-production-',
      expect.any(Function),
    );
    expect(download.run).toHaveBeenCalledWith({
      destinationPath: DUMP_PATH,
      key: KEY,
    });
    expect(archive.writeRestoreScript).toHaveBeenCalledWith({
      dumpPath: DUMP_PATH,
      outputPath: SCRIPT_PATH,
    });
    expect(productionRestore.restore).toHaveBeenCalledWith({
      scriptPath: SCRIPT_PATH,
      databaseUrl: PRODUCTION,
    });
    expect(query.appliedMigrations).toHaveBeenCalledWith(PRODUCTION);
  });

  it('downloads and inspects before touching production', async () => {
    await service.run(REAL);

    const downloaded = defined(download.run.mock.invocationCallOrder[0]);
    const inspected = defined(inspection.inspect.mock.invocationCallOrder[0]);
    const connected = defined(
      query.existingKeyTables.mock.invocationCallOrder[0],
    );
    const read = defined(query.keyTableRowCounts.mock.invocationCallOrder[0]);
    const restored = defined(
      productionRestore.restore.mock.invocationCallOrder[0],
    );
    expect(downloaded).toBeLessThan(inspected);
    expect(inspected).toBeLessThan(connected);
    expect(connected).toBeLessThan(read);
    expect(read).toBeLessThan(restored);
  });

  it('restores the named backup', async () => {
    await expect(
      service.run({ ...REAL, key: 'production/old.dump' }),
    ).resolves.toMatchObject({ key: 'production/old.dump' });
    expect(download.run).toHaveBeenCalledWith(
      expect.objectContaining({ key: 'production/old.dump' }),
    );
  });

  it('reads the checkout migrations before downloading, so a broken checkout fails fast', async () => {
    localMigrations.list.mockImplementation(() => {
      throw new Error('No migrations found in /x');
    });

    await expect(service.run(REAL)).rejects.toThrow('No migrations found');
    expect(download.run).not.toHaveBeenCalled();
  });

  it('leaves production untouched when the download fails', async () => {
    download.run.mockRejectedValue(new Error('AccessDenied'));

    await expect(service.run(REAL)).rejects.toThrow('AccessDenied');
    expect(query.existingKeyTables).not.toHaveBeenCalled();
    expect(productionRestore.restore).not.toHaveBeenCalled();
  });

  it('leaves production untouched when the backup fails inspection', async () => {
    inspection.inspect.mockRejectedValue(
      new Error('The backup is not safe to restore into production'),
    );

    await expect(service.run(REAL)).rejects.toThrow('not safe to restore');
    expect(productionRestore.restore).not.toHaveBeenCalled();
  });

  it('reports a production without game_data as null counts and still restores', async () => {
    query.existingKeyTables.mockResolvedValue([]);
    query.keyTableRowCounts.mockReset();
    query.keyTableRowCounts.mockResolvedValue(BACKUP_COUNTS);

    await expect(service.run(REAL)).resolves.toEqual({
      mode: 'restored',
      key: KEY,
      restoredMigrations: 2,
      tableRowCounts: BACKUP_COUNTS,
      previousTableRowCounts: {
        coaches: null,
        teams: null,
        players: null,
        matches: null,
        competitions: null,
      },
    });
    // Only the read-back after the restore counts rows.
    expect(query.keyTableRowCounts).toHaveBeenCalledTimes(1);
    expect(query.keyTableRowCounts).toHaveBeenCalledWith(PRODUCTION);
    expect(productionRestore.restore).toHaveBeenCalled();
  });

  it('counts only the key tables production still has, in a dry run', async () => {
    query.existingKeyTables.mockResolvedValue(['coaches', 'teams']);
    query.keyTableRowCounts.mockReset();
    query.keyTableRowCounts.mockResolvedValue({ coaches: 4, teams: 6 });

    await expect(service.run({ dryRun: true })).resolves.toMatchObject({
      production: {
        tableRowCounts: {
          coaches: 4,
          teams: 6,
          players: null,
          matches: null,
          competitions: null,
        },
      },
    });
    expect(query.keyTableRowCounts).toHaveBeenCalledWith(PRODUCTION, [
      'coaches',
      'teams',
    ]);
  });

  it('says nothing changed when production cannot be reached, with the password masked', async () => {
    const cause = new Error('psql exited with code 2: connection refused');
    query.existingKeyTables.mockRejectedValue(cause);

    const error = await failure(REAL);

    expect(error.cause).toBe(cause);
    expect(redactor.mask).toHaveBeenCalledWith(PRODUCTION);
    expect(error.message).toBe(
      `Could not read ${MASKED} before restoring; nothing was changed. ` +
        'psql exited with code 2: connection refused',
    );
    expect(error.message).not.toContain('hunter2');
    expect(query.keyTableRowCounts).not.toHaveBeenCalled();
    expect(productionRestore.restore).not.toHaveBeenCalled();
  });

  it('says nothing changed when counting production rows fails', async () => {
    const cause = new Error('psql exited with code 1: timeout');
    query.keyTableRowCounts.mockReset();
    query.keyTableRowCounts.mockRejectedValue(cause);

    const error = await failure(REAL);

    expect(error.cause).toBe(cause);

    expect(error.message).toBe(
      `Could not read ${MASKED} before restoring; nothing was changed. ` +
        'psql exited with code 1: timeout',
    );
    expect(productionRestore.restore).not.toHaveBeenCalled();
  });

  it('says production is unchanged when the restore script cannot be written', async () => {
    const cause = new Error(
      'pg_restore could not read the backup (exit code 1): bad',
    );
    archive.writeRestoreScript.mockRejectedValue(cause);

    const error = await failure(REAL);

    expect(error.cause).toBe(cause);

    expect(error.message).toBe(
      `Could not prepare ${KEY} for restoring; ${MASKED} is unchanged. ` +
        'pg_restore could not read the backup (exit code 1): bad',
    );
    expect(productionRestore.restore).not.toHaveBeenCalled();
  });

  it('says production is unchanged when the restore fails, since it ran in one transaction', async () => {
    const cause = new Error('psql exited with code 3: ERROR: division by zero');
    productionRestore.restore.mockRejectedValue(cause);

    const error = await failure(REAL);

    expect(error.cause).toBe(cause);

    expect(error.message).toBe(
      `Restoring ${KEY} into ${MASKED} failed. The wipe and the restore run ` +
        'in one transaction, so production is unchanged. ' +
        'psql exited with code 3: ERROR: division by zero',
    );
    expect(error.message).not.toContain('hunter2');
    expect(query.appliedMigrations).not.toHaveBeenCalled();
  });

  it('describes a non-Error rejection too', async () => {
    productionRestore.restore.mockRejectedValue('boom');

    await expect(failure(REAL)).resolves.toHaveProperty(
      'message',
      expect.stringMatching(/production is unchanged\. boom$/v),
    );
  });

  it('says the data is in place when reading back the restored database fails', async () => {
    const cause = new Error('psql exited with code 1: timeout');
    query.appliedMigrations.mockRejectedValue(cause);

    const error = await failure(REAL);

    expect(error.cause).toBe(cause);

    expect(error.message).toBe(
      `Restored ${KEY} into ${MASKED}, but reading the restored database ` +
        'back failed: psql exited with code 1: timeout',
    );
  });
});
