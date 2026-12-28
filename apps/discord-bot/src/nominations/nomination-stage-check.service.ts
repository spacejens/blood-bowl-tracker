import { NominationStagesService } from '@blood-bowl-tracker/game-data';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Injectable, Logger, OnModuleInit } from '@nestjs/common';

import { DiscordBotConfigService } from '../discord-bot-config.service';
import { ClockService } from '../shared/clock.service';
import { NominationStageTimerService } from './nomination-stage-timer.service';

/** How long after a failed check the next one tries again. */
const RETRY_DELAY_MS = 5 * 60 * 1000;

/**
 * Moves competitions on to their next nomination stage when due, and arms a
 * timer to run again when the next grace period ends. Also run by the daily
 * clock, after each live import and after `/opennominations`; a failure is
 * logged and retried, never thrown, so it cannot fail any of them.
 *
 * Only a check arms the timer, and checks run on the active machine only.
 */
@Injectable()
export class NominationStageCheckService implements OnModuleInit {
  private readonly logger = new Logger(NominationStageCheckService.name);
  /** Settles when the last requested check is done. */
  private latest: Promise<void> = Promise.resolve();

  constructor(
    private readonly stages: NominationStagesService,
    private readonly config: DiscordBotConfigService,
    private readonly clock: ClockService,
    private readonly errorLog: ErrorLogService,
    private readonly timer: NominationStageTimerService,
  ) {}

  onModuleInit(): void {
    // Read the setting now, so an invalid one fails startup rather than
    // every check.
    this.config.getNominationGracePeriodHours();
  }

  /**
   * Checks run one at a time, so an older reading of the next deadline cannot
   * replace the timer a newer one armed.
   */
  check(): Promise<void> {
    this.latest = this.latest.then(() => this.advanceAndArm());
    return this.latest;
  }

  private async advanceAndArm(): Promise<void> {
    try {
      const { graceStarted, votingStarted } = await this.stages.advance({
        now: this.clock.now(),
        gracePeriodHours: this.config.getNominationGracePeriodHours(),
      });
      if (graceStarted.length > 0) {
        this.logger.log(
          `Nomination grace period started for competition(s) ${graceStarted.join(', ')}`,
        );
      }
      if (votingStarted.length > 0) {
        this.logger.log(
          `Nominations closed for competition(s) ${votingStarted.join(', ')}`,
        );
      }
      await this.armForNextGraceEnd();
    } catch (error) {
      this.errorLog.logError(
        this.logger,
        'Failed to check nomination stages',
        error,
      );
      this.armCheck(RETRY_DELAY_MS);
    }
  }

  private async armForNextGraceEnd(): Promise<void> {
    const graceEndsAt = await this.stages.nextGraceEnd();
    if (graceEndsAt === undefined) {
      this.timer.clear();
      return;
    }
    this.armCheck(graceEndsAt.getTime() - this.clock.now().getTime());
  }

  private armCheck(delayMs: number): void {
    this.timer.arm(delayMs, () => void this.check());
  }
}
