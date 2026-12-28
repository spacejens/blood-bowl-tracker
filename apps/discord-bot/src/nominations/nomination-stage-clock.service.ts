import { Injectable } from '@nestjs/common';
import { SchedulerRegistry } from '@nestjs/schedule';
import { CronJob } from 'cron';

import { NominationStageCheckService } from './nomination-stage-check.service';

export const NOMINATION_STAGE_CLOCK_CRON = '0 1 * * *';
export const NOMINATION_STAGE_CLOCK_JOB_NAME = 'nomination-stage-clock';

/**
 * Checks nomination stages at startup and then daily at 01:00 UTC, on the
 * active machine only. The daily run catches a deciding match that arrived
 * through a bulk import; grace period deadlines have their own timer (see
 * `NominationStageCheckService`).
 */
@Injectable()
export class NominationStageClockService {
  constructor(
    private readonly stageCheck: NominationStageCheckService,
    private readonly registry: SchedulerRegistry,
  ) {}

  start(): void {
    const job: CronJob = CronJob.from({
      cronTime: NOMINATION_STAGE_CLOCK_CRON,
      timeZone: 'UTC',
      onTick: () => void this.stageCheck.check(),
    });
    this.registry.addCronJob(NOMINATION_STAGE_CLOCK_JOB_NAME, job);
    job.start();
    void this.stageCheck.check();
  }
}
