import { Injectable } from '@nestjs/common';

import { BackupConfigService } from '../config/backup-config.service';
import { RetentionService } from '../retention/retention.service';
import { BackupStorageService } from '../storage/backup-storage.service';

export interface PruneBackupsResult {
  readonly retentionDays: number;
  readonly retentionWeeks: number;
  readonly retentionMonths: number;
  readonly deleted: readonly string[];
  readonly kept: number;
}

/** `prune`: delete every backup the retention policy says has expired. */
@Injectable()
export class PruneBackupsService {
  constructor(
    private readonly config: BackupConfigService,
    private readonly storage: BackupStorageService,
    private readonly retention: RetentionService,
  ) {}

  async run(): Promise<PruneBackupsResult> {
    const retentionDays = this.config.getRetentionDays();
    const retentionWeeks = this.config.getRetentionWeeks();
    const retentionMonths = this.config.getRetentionMonths();
    const backups = await this.storage.list();
    const deleted = this.retention
      .selectExpired(backups, {
        now: new Date(),
        retentionDays,
        retentionWeeks,
        retentionMonths,
      })
      .map((backup) => backup.key);
    const done: string[] = [];
    for (const key of deleted) {
      try {
        await this.storage.delete([key]);
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        throw new Error(
          `Prune failed deleting ${key} (already deleted: ${
            done.length === 0 ? 'none' : done.join(', ')
          }): ${reason}`,
          { cause: error },
        );
      }
      done.push(key);
    }
    return {
      retentionDays,
      retentionWeeks,
      retentionMonths,
      deleted,
      kept: backups.length - deleted.length,
    };
  }
}
