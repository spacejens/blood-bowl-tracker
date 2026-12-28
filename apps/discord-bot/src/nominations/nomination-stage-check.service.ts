import { NominationStagesService } from '@blood-bowl-tracker/game-data';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Injectable, Logger, OnModuleInit } from '@nestjs/common';

import { DatabaseTimeoutService } from '../database-timeout.service';
import { DiscordBotConfigService } from '../discord-bot-config.service';
import { ClockService } from '../shared/clock.service';
import { NominationStageTimerService } from './nomination-stage-timer.service';

/** How long after a failed check the next one tries again. */
const RETRY_DELAY_MS = 5 * 60 * 1000;
/** How long a check may take before the next one stops waiting for it. */
const CHECK_TIME_LIMIT_MS = 30 * 1000;

type CheckOutcome = 'done' | 'timed_out';

/** One run of the check. An abandoned one no longer touches the timer. */
interface CheckRun {
  abandoned: boolean;
}

/**
 * Moves competitions on to their next nomination stage when due, and arms a
 * timer to run again when the next grace period ends. Also run by the daily
 * clock, after each live import and after `/opennominations`; a check that
 * fails or stalls is logged and retried, never thrown, so it cannot fail any of
 * them.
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
    private readonly databaseTimeout: DatabaseTimeoutService,
  ) {}

  onModuleInit(): void {
    // Read the setting now, so an invalid one fails startup rather than
    // every check.
    this.config.getNominationGracePeriodHours();
  }

  /**
   * Checks run one at a time, so an older reading of the next deadline cannot
   * replace the timer a newer one armed. Each has a time limit, so a stalled
   * query cannot block the checks after it.
   */
  check(): Promise<void> {
    this.latest = this.latest
      .then(() => this.runWithTimeLimit())
      // Only reporting a failure can reject here; the chain must survive it.
      .catch(() => undefined);
    return this.latest;
  }

  private async runWithTimeLimit(): Promise<void> {
    const run: CheckRun = { abandoned: false };
    try {
      const outcome = await this.databaseTimeout.run<CheckOutcome>(
        this.advanceAndArm(run),
        'timed_out',
        CHECK_TIME_LIMIT_MS,
      );
      if (outcome === 'timed_out') {
        throw new Error(
          `Nomination stage check did not finish within ${CHECK_TIME_LIMIT_MS} ms`,
        );
      }
    } catch (error) {
      run.abandoned = true;
      this.timer.armIfSooner(RETRY_DELAY_MS, () => void this.check());
      this.errorLog.logError(
        this.logger,
        'Failed to check nomination stages',
        error,
      );
    }
  }

  private async advanceAndArm(run: CheckRun): Promise<CheckOutcome> {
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
    await this.armForNextGraceEnd(run);
    return 'done';
  }

  private async armForNextGraceEnd(run: CheckRun): Promise<void> {
    const graceEndsAt = await this.stages.nextGraceEnd();
    if (run.abandoned) {
      return;
    }
    if (graceEndsAt === undefined) {
      this.timer.clear();
      return;
    }
    this.timer.arm(
      graceEndsAt.getTime() - this.clock.now().getTime(),
      () => void this.check(),
    );
  }
}
