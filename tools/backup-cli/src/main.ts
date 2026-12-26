#!/usr/bin/env node

import { runCli } from '@blood-bowl-tracker/cli-shared';
import type { INestApplicationContext } from '@nestjs/common';

import { AppModule } from './app.module';
import { BackupAlertArgsService } from './backup-alert/backup-alert-args.service';
import { RaiseAlertService } from './backup-alert/raise-alert.service';
import { ResolveAlertService } from './backup-alert/resolve-alert.service';
import { CheckFreshnessService } from './check-freshness/check-freshness.service';
import { CreateBackupService } from './create-backup/create-backup.service';
import type { DownloadBackupRequest } from './download-backup/download-backup.service';
import { DownloadBackupService } from './download-backup/download-backup.service';
import { PruneBackupsService } from './prune-backups/prune-backups.service';
import type { RestoreBackupRequest } from './restore-backup/restore-backup.service';
import { RestoreBackupService } from './restore-backup/restore-backup.service';
import { RestoreProductionService } from './restore-production/restore-production.service';
import { RestoreProductionArgsService } from './restore-production/restore-production-args.service';
import { BackupStorageService } from './storage/backup-storage.service';
import type { VerifyBackupRequest } from './verify-backup/verify-backup.service';
import { VerifyBackupService } from './verify-backup/verify-backup.service';

const SUBCOMMANDS = [
  'create',
  'list',
  'prune',
  'check-freshness',
  'download',
  'verify',
  'restore',
  'restore-production',
  'raise-alert',
  'resolve-alert',
] as const;

type Subcommand = (typeof SUBCOMMANDS)[number];

const DOWNLOAD_USAGE =
  'Usage: node dist/main.js download <destination-path> [<backup-key>] ' +
  '(downloads the newest backup when the key is omitted)';

const VERIFY_USAGE =
  'Usage: node dist/main.js verify <target-database-url> [<backup-key>] ' +
  '(restores the newest backup when the key is omitted; the target must be ' +
  'an empty database on localhost)';

/** Arguments for `download`, `verify`, `restore` and `restore-production`; undefined for every other subcommand. */
interface DispatchArgs {
  readonly download: DownloadBackupRequest | undefined;
  readonly verify: VerifyBackupRequest | undefined;
  readonly restore: RestoreBackupRequest | undefined;
  /** Raw tokens; parsed by `RestoreProductionArgsService` once the context exists. */
  readonly restoreProduction: readonly string[] | undefined;
}

function readDownloadRequest(): DownloadBackupRequest {
  const destinationPath = process.argv.at(3);
  const key = process.argv.at(4);
  if (destinationPath === undefined || destinationPath === '') {
    throw new Error(DOWNLOAD_USAGE);
  }
  return key === undefined || key === ''
    ? { destinationPath }
    : { destinationPath, key };
}

function readVerifyRequest(): VerifyBackupRequest {
  const targetDatabaseUrl = process.argv.at(3);
  const key = process.argv.at(4);
  if (targetDatabaseUrl === undefined || targetDatabaseUrl === '') {
    throw new Error(VERIFY_USAGE);
  }
  return key === undefined || key === ''
    ? { targetDatabaseUrl }
    : { targetDatabaseUrl, key };
}

/** `restore [<backup-key>]`: the key is optional, so there is no usage error. */
function readRestoreRequest(): RestoreBackupRequest {
  const key = process.argv.at(3);
  return key === undefined || key === '' ? {} : { key };
}

function readArgs(subcommand: Subcommand): DispatchArgs {
  return {
    download: subcommand === 'download' ? readDownloadRequest() : undefined,
    verify: subcommand === 'verify' ? readVerifyRequest() : undefined,
    restore: subcommand === 'restore' ? readRestoreRequest() : undefined,
    restoreProduction:
      subcommand === 'restore-production' ? process.argv.slice(3) : undefined,
  };
}

function dispatch(
  app: INestApplicationContext,
  subcommand: Subcommand,
  args: DispatchArgs,
): Promise<unknown> {
  switch (subcommand) {
    case 'create':
      return app.get(CreateBackupService).run();
    case 'list':
      return app.get(BackupStorageService).list();
    case 'prune':
      return app.get(PruneBackupsService).run();
    case 'check-freshness':
      return app.get(CheckFreshnessService).run();
    case 'download': {
      if (args.download === undefined) {
        throw new Error(DOWNLOAD_USAGE);
      }
      return app.get(DownloadBackupService).run(args.download);
    }
    case 'verify': {
      if (args.verify === undefined) {
        throw new Error(VERIFY_USAGE);
      }
      return app.get(VerifyBackupService).run(args.verify);
    }
    case 'restore':
      return app.get(RestoreBackupService).run(args.restore ?? {});
    case 'restore-production': {
      const request = app
        .get(RestoreProductionArgsService)
        .parse(args.restoreProduction ?? []);
      return app.get(RestoreProductionService).run(request);
    }
    case 'raise-alert': {
      const raiseRequest = app.get(BackupAlertArgsService).parse(process.argv);
      return app.get(RaiseAlertService).run(raiseRequest);
    }
    case 'resolve-alert': {
      const resolveRequest = app
        .get(BackupAlertArgsService)
        .parse(process.argv);
      return app.get(ResolveAlertService).run(resolveRequest);
    }
  }
}

void runCli({
  argv: process.argv,
  subcommands: SUBCOMMANDS,
  module: AppModule,
  readArgs,
  dispatch,
});
