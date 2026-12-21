import { DevWorkflowSharedModule } from '@blood-bowl-tracker/dev-workflow-shared';
import { ProductionAccessModule } from '@blood-bowl-tracker/production-access';
import { Module } from '@nestjs/common';

import { ArchiveParserService } from './archive/archive-parser.service';
import { PgArchiveService } from './archive/pg-archive.service';
import { BackupAlertArgsService } from './backup-alert/backup-alert-args.service';
import { BackupAlertIssuesService } from './backup-alert/backup-alert-issues.service';
import { RaiseAlertService } from './backup-alert/raise-alert.service';
import { ResolveAlertService } from './backup-alert/resolve-alert.service';
import { BackupFreshnessService } from './check-freshness/backup-freshness.service';
import { CheckFreshnessService } from './check-freshness/check-freshness.service';
import {
  BACKUP_CONFIG_PATH,
  BACKUP_ENV,
  BackupConfigService,
  DEFAULT_BACKUP_CONFIG_PATH,
} from './config/backup-config.service';
import { CreateBackupService } from './create-backup/create-backup.service';
import { DownloadBackupService } from './download-backup/download-backup.service';
import { PgDumpService } from './dump/pg-dump.service';
import {
  DEFAULT_MIGRATIONS_DIR,
  LocalMigrationsService,
  MIGRATIONS_DIR,
} from './migrations/local-migrations.service';
import { PruneBackupsService } from './prune-backups/prune-backups.service';
import { PgRestoreService } from './restore/pg-restore.service';
import { GameEventPositionRebaseService } from './restore-backup/game-event-position-rebase.service';
import { LocalDatabaseWipeService } from './restore-backup/local-database-wipe.service';
import { RestoreBackupService } from './restore-backup/restore-backup.service';
import { BackupInspectionService } from './restore-production/backup-inspection.service';
import { ProductionRestoreService } from './restore-production/production-restore.service';
import { RestoreProductionService } from './restore-production/restore-production.service';
import { RestoreProductionArgsService } from './restore-production/restore-production-args.service';
import { RetentionService } from './retention/retention.service';
import { BackupStorageService } from './storage/backup-storage.service';
import { S3ClientFactoryService } from './storage/s3-client-factory.service';
import { TempDirService } from './temp-dir/temp-dir.service';
import { BackupChecksService } from './verify-backup/backup-checks.service';
import { RestoredDatabaseQueryService } from './verify-backup/restored-database-query.service';
import { VerifyBackupService } from './verify-backup/verify-backup.service';

@Module({
  imports: [DevWorkflowSharedModule, ProductionAccessModule],
  providers: [
    { provide: BACKUP_CONFIG_PATH, useValue: DEFAULT_BACKUP_CONFIG_PATH },
    { provide: BACKUP_ENV, useValue: process.env },
    BackupConfigService,
    S3ClientFactoryService,
    BackupStorageService,
    TempDirService,
    PgDumpService,
    RetentionService,
    CreateBackupService,
    PruneBackupsService,
    BackupFreshnessService,
    CheckFreshnessService,
    DownloadBackupService,
    { provide: MIGRATIONS_DIR, useValue: DEFAULT_MIGRATIONS_DIR },
    LocalMigrationsService,
    BackupChecksService,
    RestoredDatabaseQueryService,
    PgRestoreService,
    LocalDatabaseWipeService,
    GameEventPositionRebaseService,
    VerifyBackupService,
    RestoreBackupService,
    ArchiveParserService,
    PgArchiveService,
    ProductionRestoreService,
    BackupInspectionService,
    RestoreProductionService,
    RestoreProductionArgsService,
    BackupAlertArgsService,
    BackupAlertIssuesService,
    RaiseAlertService,
    ResolveAlertService,
  ],
})
export class AppModule {}
