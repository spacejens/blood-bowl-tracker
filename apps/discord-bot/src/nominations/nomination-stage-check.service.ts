import { NominationStagesService } from '@blood-bowl-tracker/game-data';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Injectable, Logger, OnModuleInit } from '@nestjs/common';

import { DatabaseTimeoutService } from '../database-timeout.service';
import { DiscordBotConfigService } from '../discord-bot-config.service';
import { ClockService } from '../shared/clock.service';
import type { AnnouncementsOutcome } from './nomination-announcements.service';
import { NominationAnnouncementsService } from './nomination-announcements.service';
import { NominationStageTimerService } from './nomination-stage-timer.service';
import { NominationVoteCloserService } from './nomination-vote-closer.service';
import { SeasonLeaderNominationsService } from './season-leader-nominations.service';

/** How long after a failed check the next one tries again. */
const RETRY_DELAY_MS = 5 * 60 * 1000;
/** How long a check may take before the next one stops waiting for it. */
const CHECK_TIME_LIMIT_MS = 30 * 1000;
/**
 * How long the announcements after a check may take before the next check
 * stops waiting for them, and then the posts of the season leaders. Longer
 * than for the check itself, since Discord's REST client retries on its own.
 */
const SEND_TIME_LIMIT_MS = 60 * 1000;

type CheckOutcome = 'done' | 'timed_out';

/** One run of the check. An abandoned one no longer touches the timer. */
interface CheckRun {
  abandoned: boolean;
}

/**
 * Moves competitions on to their next nomination stage when due, nominating
 * the statistical leaders of one in its grace period before its voting can
 * start, and closes the rounds of voting that are over. Then arms a timer to
 * run again at the next grace period or voting deadline, announces what is due
 * in the nominations channel and posts the leaders' nominations, in that
 * order, so the last call comes first. Also run by the daily clock, after each
 * live import, after `/opennominations` and after `/removenomination`; a check
 * or announcement that fails or stalls is logged and retried, never thrown, so
 * it cannot fail any of them. A leader's post is not retried.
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
    private readonly announcements: NominationAnnouncementsService,
    private readonly closer: NominationVoteCloserService,
    private readonly leaders: SeasonLeaderNominationsService,
  ) {}

  onModuleInit(): void {
    // Read the settings now, so an invalid one fails startup rather than
    // every check.
    this.config.getNominationGracePeriodHours();
    this.config.getNominationVotingPeriodHours();
    this.config.getNominationRevotePeriodHours();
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
      this.armRetry();
      this.errorLog.logError(
        this.logger,
        'Failed to check nomination stages',
        error,
      );
      // Not waited for: the failure may last, and must be told about.
      void this.leaders.sendReports();
      return;
    }
    await this.announceWithTimeLimit();
    await this.postLeadersWithTimeLimit();
  }

  /**
   * Announcements that outlast the limit carry on by themselves. That is safe
   * next to a later check, since announcement runs take turns. A retry is armed
   * at the limit, and again by the work itself if it fails: a
   * later check may have replaced the first one while the message was still
   * claimed. A message left unsent because the bot is shutting down is no
   * failure, so it arms none.
   */
  private async announceWithTimeLimit(): Promise<void> {
    try {
      const work = this.announcements.announceDue().then(async (result) => {
        if (result === 'failed') {
          this.armRetry();
        }
        await this.armForStartedVotes();
        return result;
      });
      const outcome = await this.databaseTimeout.run<
        AnnouncementsOutcome | 'timed_out'
      >(work, 'timed_out', SEND_TIME_LIMIT_MS);
      if (outcome === 'timed_out') {
        throw new Error(
          `Nomination announcements did not finish within ${SEND_TIME_LIMIT_MS} ms`,
        );
      }
    } catch (error) {
      this.armRetry();
      this.errorLog.logError(
        this.logger,
        'Failed to announce nominations',
        error,
      );
    }
  }

  /**
   * Posts that outlast the limit carry on by themselves, and a later check
   * never sends the same one, so nothing is retried here.
   */
  private async postLeadersWithTimeLimit(): Promise<void> {
    try {
      const outcome = await this.databaseTimeout.run<CheckOutcome>(
        this.leaders.sendPending().then((): CheckOutcome => 'done'),
        'timed_out',
        SEND_TIME_LIMIT_MS,
      );
      if (outcome === 'timed_out') {
        throw new Error(
          `Season leader nominations were not posted within ${SEND_TIME_LIMIT_MS} ms; posting goes on`,
        );
      }
    } catch (error) {
      this.errorLog.logError(
        this.logger,
        'Failed to post season leader nominations',
        error,
      );
    }
  }

  private armRetry(): void {
    this.timer.armIfSooner(RETRY_DELAY_MS, () => void this.check());
  }

  private async advanceAndArm(run: CheckRun): Promise<CheckOutcome> {
    const now = this.clock.now();
    const graceStarted = await this.stages.startGracePeriods({
      now,
      gracePeriodHours: this.config.getNominationGracePeriodHours(),
    });
    if (graceStarted.length > 0) {
      this.logger.log(
        `Nomination grace period started for competition(s) ${graceStarted.join(', ')}`,
      );
    }
    const leaders = await this.leaders.nominateDue(now);
    const votingStarted = await this.stages.startVoting(now);
    if (votingStarted.length > 0) {
      this.logger.log(
        `Nominations closed for competition(s) ${votingStarted.join(', ')}`,
      );
    }
    // Before the announcements, so no ballot is posted for a round that is
    // already over or has nobody to vote for.
    const closing = await this.closer.closeDue(now);
    await this.armForNextDeadline(run, now);
    // After the timer is set, since setting it replaces an earlier retry.
    if ((leaders === 'failed' || closing === 'failed') && !run.abandoned) {
      this.armRetry();
    }
    return 'done';
  }

  private async armForNextDeadline(run: CheckRun, now: Date): Promise<void> {
    const deadline = await this.stages.nextDeadline(now);
    if (run.abandoned) {
      return;
    }
    if (deadline === undefined) {
      this.timer.clear();
      return;
    }
    this.timer.arm(
      deadline.getTime() - this.clock.now().getTime(),
      () => void this.check(),
    );
  }

  /** Posting a ballot starts a round, whose deadline no timer waits for yet. */
  private async armForStartedVotes(): Promise<void> {
    const now = this.clock.now();
    const deadline = await this.stages.nextDeadline(now);
    if (deadline !== undefined) {
      this.timer.armIfSooner(
        deadline.getTime() - now.getTime(),
        () => void this.check(),
      );
    }
  }
}
