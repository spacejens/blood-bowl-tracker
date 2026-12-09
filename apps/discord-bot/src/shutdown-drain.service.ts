import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';

import { TpFeedListenerService } from './tp-feed/tp-feed-listener.service';
import { TpImportShutdownService } from './tp-import/tp-import-shutdown.service';

/**
 * The longest a shutdown waits, after the TP import drain, for the TP feed
 * to post the lines its finished imports still owe. With the drain's 285 s
 * at most, a shutdown lasts at most 290 s, inside `fly.toml`'s
 * `kill_timeout` (300 s).
 */
export const SHUTDOWN_FEED_SETTLE_TIMEOUT_MS = 5_000;

/**
 * Lets running TP imports finish when the bot shuts down (`main.ts` enables
 * Nest's shutdown hooks, so SIGINT and SIGTERM start the shutdown).
 *
 * After the drain, the TP feed's message handling still in flight is given
 * up to `SHUTDOWN_FEED_SETTLE_TIMEOUT_MS` to settle: an import that finished
 * during the wait, and the queued jobs refused behind it, have their failure
 * lines and reactions posted by the feed listener, not by the drain. A
 * failing or hanging wait is logged and never stops the shutdown.
 *
 * Provided in `AppModule` itself, deliberately, and as `onModuleDestroy`
 * rather than `beforeApplicationShutdown`. Nest runs every
 * `onModuleDestroy` before any `beforeApplicationShutdown`, module by
 * module from the root outward, with `@Global()` modules last. So this
 * runs first: before `AdvisoryLockModule` releases the leader lock (which
 * would let the standby open a second Discord session while this machine
 * still answers, and make this machine's lock health check exit it), and
 * before the global `DiscordClientModule` disconnects, so the interrupted
 * imports can still be reported in Discord.
 */
@Injectable()
export class ShutdownDrainService implements OnModuleDestroy {
  private readonly logger = new Logger(ShutdownDrainService.name);

  constructor(
    private readonly tpImportShutdown: TpImportShutdownService,
    private readonly feedListener: TpFeedListenerService,
    private readonly errorLog: ErrorLogService,
  ) {}

  async onModuleDestroy(): Promise<void> {
    await this.tpImportShutdown.drain();
    await this.settleFeed();
  }

  /** Waits for the TP feed's handling in flight, bounded; never rejects. */
  private async settleFeed(): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timedOut = new Promise<'timedOut'>((resolve) => {
      timer = setTimeout(
        () => resolve('timedOut'),
        SHUTDOWN_FEED_SETTLE_TIMEOUT_MS,
      );
    });
    try {
      const outcome = await Promise.race([
        this.feedListener.settle().then(() => 'done' as const),
        timedOut,
      ]);
      if (outcome === 'timedOut') {
        this.logger.warn(
          `Posting the TP feed's last lines did not finish within ${SHUTDOWN_FEED_SETTLE_TIMEOUT_MS} ms`,
        );
      }
    } catch (error) {
      this.errorLog.logError(
        this.logger,
        "Failed to wait for the TP feed's last lines",
        error,
      );
    } finally {
      clearTimeout(timer);
    }
  }
}
