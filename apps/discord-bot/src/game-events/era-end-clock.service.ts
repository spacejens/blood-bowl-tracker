import { EraEndEventsService } from '@blood-bowl-tracker/game-data';
import { GameEventOriginContextService } from '@blood-bowl-tracker/game-events';
import { EraEndDateService } from '@blood-bowl-tracker/game-rules';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Injectable, Logger } from '@nestjs/common';
import { SchedulerRegistry } from '@nestjs/schedule';
import { CronJob } from 'cron';

import { ClockService } from '../shared/clock.service';

export const ERA_END_CLOCK_CRON = '0 6 * * *';
export const ERA_END_CLOCK_JOB_NAME = 'era-end-clock';

/**
 * Publishes `era_ended` for eras whose end date has passed: once at
 * startup and then daily at 06:00 UTC, on the active machine only. Each era
 * is published once (see `EraEndEventsService`), so a run after downtime
 * catches up. The events carry the `clock` origin.
 */
@Injectable()
export class EraEndClockService {
  private readonly logger = new Logger(EraEndClockService.name);

  constructor(
    private readonly eraEndEvents: EraEndEventsService,
    private readonly originContext: GameEventOriginContextService,
    private readonly clock: ClockService,
    private readonly registry: SchedulerRegistry,
    private readonly errorLog: ErrorLogService,
    private readonly eraEndDate: EraEndDateService,
  ) {}

  start(): void {
    const job: CronJob<null, null> = CronJob.from({
      cronTime: ERA_END_CLOCK_CRON,
      timeZone: 'UTC',
      onTick: () => void this.tick(),
    });
    this.registry.addCronJob(ERA_END_CLOCK_JOB_NAME, job);
    job.start();
    void this.tick();
  }

  /** One run; a failure is logged, never thrown into the timer. */
  async tick(): Promise<void> {
    try {
      const today = this.eraEndDate.isoDayOf(this.clock.now());
      const published = await this.originContext.run('clock', () =>
        this.eraEndEvents.publishEndedEras(today),
      );
      if (published > 0) {
        this.logger.log(`Published era_ended for ${published} era(s)`);
      }
    } catch (error) {
      this.errorLog.logError(
        this.logger,
        'Failed to publish ended eras',
        error,
      );
    }
  }
}
