import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';

import { NominationAnnouncementsService } from './nominations/nomination-announcements.service';
import { SeasonLeaderNominationsService } from './nominations/season-leader-nominations.service';
import { TpFeedListenerService } from './tp-feed/tp-feed-listener.service';
import { TpImportShutdownService } from './tp-import/tp-import-shutdown.service';

/**
 * The longest a shutdown waits, after the TP import drain, for the TP feed
 * to post the lines its finished imports still owe, and for the nomination
 * announcements and season leader posts in flight (all at once). With the
 * drain's 285 s at most, a shutdown lasts at most 290 s, inside `fly.toml`'s
 * `kill_timeout` (300 s).
 */
export const SHUTDOWN_FEED_SETTLE_TIMEOUT_MS = 5_000;

/** Work a shutdown waits for, and what to log if it does not finish. */
interface SettlingWork {
  work: Promise<void>;
  timeoutWarning: string;
  failureMessage: string;
}

/**
 * Lets running TP imports finish when the bot shuts down (`main.ts` enables
 * Nest's shutdown hooks, so SIGINT and SIGTERM start the shutdown).
 *
 * Before the drain, the nomination announcements stop claiming messages: a
 * claimed message that the process stops before sending is lost, while an
 * unclaimed one is sent by the next active machine's startup check. Likewise no
 * more season leader nominations are stored, since only the process that stored
 * one posts it, and an unstored one is made by the next active machine.
 *
 * After the drain, the TP feed's message handling, the announcements still in
 * flight and the season leader nominations still being stored or waiting to be
 * posted are given up to
 * `SHUTDOWN_FEED_SETTLE_TIMEOUT_MS` to settle: an import that finished during
 * the wait, and the queued jobs refused behind it, have their failure lines and
 * reactions posted by the feed listener, not by the drain. A failing or hanging
 * wait is logged and never stops the shutdown.
 *
 * Provided in `AppModule` itself, deliberately, and as `onModuleDestroy`
 * rather than `beforeApplicationShutdown`. Nest runs every
 * `onModuleDestroy` before any `beforeApplicationShutdown`, module by
 * module from the root outward, with `@Global()` modules last. So this
 * runs first: before `AdvisoryLockModule` releases the leader lock (which
 * would let the standby open a second Discord session while this machine
 * still answers), and before the global `DiscordClientModule` disconnects,
 * so the interrupted imports can still be reported in Discord.
 */
@Injectable()
export class ShutdownDrainService implements OnModuleDestroy {
  private readonly logger = new Logger(ShutdownDrainService.name);

  constructor(
    private readonly tpImportShutdown: TpImportShutdownService,
    private readonly feedListener: TpFeedListenerService,
    private readonly announcements: NominationAnnouncementsService,
    private readonly leaders: SeasonLeaderNominationsService,
    private readonly errorLog: ErrorLogService,
  ) {}

  async onModuleDestroy(): Promise<void> {
    this.announcements.stopClaiming();
    this.leaders.stopNominating();
    await this.tpImportShutdown.drain();
    await Promise.all([
      this.settle({
        work: this.feedListener.settle(),
        timeoutWarning: `Posting the TP feed's last lines did not finish within ${SHUTDOWN_FEED_SETTLE_TIMEOUT_MS} ms`,
        failureMessage: "Failed to wait for the TP feed's last lines",
      }),
      this.settle({
        work: this.announcements.settle(),
        timeoutWarning: `Sending the nomination announcements did not finish within ${SHUTDOWN_FEED_SETTLE_TIMEOUT_MS} ms`,
        failureMessage: 'Failed to wait for the nomination announcements',
      }),
      this.settle({
        work: this.leaders.settle(),
        timeoutWarning: `Posting the season leader nominations did not finish within ${SHUTDOWN_FEED_SETTLE_TIMEOUT_MS} ms`,
        failureMessage: 'Failed to wait for the season leader nominations',
      }),
    ]);
  }

  /** Waits for work in flight, bounded; never rejects. */
  private async settle({
    work,
    timeoutWarning,
    failureMessage,
  }: SettlingWork): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timedOut = new Promise<'timedOut'>((resolve) => {
      timer = setTimeout(() => {
        resolve('timedOut');
      }, SHUTDOWN_FEED_SETTLE_TIMEOUT_MS);
    });
    try {
      const outcome = await Promise.race([
        work.then(() => 'done' as const),
        timedOut,
      ]);
      if (outcome === 'timedOut') {
        this.logger.warn(timeoutWarning);
      }
    } catch (error) {
      this.errorLog.logError(this.logger, failureMessage, error);
    } finally {
      clearTimeout(timer);
    }
  }
}
