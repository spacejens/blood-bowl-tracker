import { GameEventPrunerService } from '@blood-bowl-tracker/game-events';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Injectable, Logger } from '@nestjs/common';
import { SchedulerRegistry } from '@nestjs/schedule';
import { CronJob } from 'cron';

export const GAME_EVENT_PRUNING_CRON = '0 7 * * *';
export const GAME_EVENT_PRUNING_JOB_NAME = 'game-event-pruning';

/**
 * Deletes game events no subscriber still needs (see
 * `GameEventPrunerService`): once at startup and then daily at 07:00 UTC,
 * on the active machine only.
 */
@Injectable()
export class GameEventPruningClockService {
  private readonly logger = new Logger(GameEventPruningClockService.name);

  constructor(
    private readonly pruner: GameEventPrunerService,
    private readonly registry: SchedulerRegistry,
    private readonly errorLog: ErrorLogService,
  ) {}

  start(): void {
    const job: CronJob<null, null> = CronJob.from({
      cronTime: GAME_EVENT_PRUNING_CRON,
      timeZone: 'UTC',
      onTick: () => void this.tick(),
    });
    this.registry.addCronJob(GAME_EVENT_PRUNING_JOB_NAME, job);
    job.start();
    void this.tick();
  }

  /** One run; a failure is logged, never thrown into the timer. */
  async tick(): Promise<void> {
    try {
      const pruned = await this.pruner.prune();
      if (pruned > 0) {
        this.logger.log(`Pruned ${pruned} game event(s)`);
      }
    } catch (error) {
      this.errorLog.logError(this.logger, 'Failed to prune game events', error);
    }
  }
}
