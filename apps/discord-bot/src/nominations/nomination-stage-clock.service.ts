import { Injectable } from '@nestjs/common';
import { SchedulerRegistry } from '@nestjs/schedule';
import { CronJob } from 'cron';

import { NominationStageCheckService } from './nomination-stage-check.service';

export const NOMINATION_STAGE_CLOCK_CRON = '*/5 * * * *';
export const NOMINATION_STAGE_CLOCK_JOB_NAME = 'nomination-stage-clock';

/**
 * Checks nomination stages at startup and then every five minutes, on the
 * active machine only.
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
