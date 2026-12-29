import { AdvisoryLockService } from '@blood-bowl-tracker/db';
import { DiscordClientService } from '@blood-bowl-tracker/discord-client';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';

import { BountiesChannelCheckService } from '../bounty-announcements/bounties-channel-check.service';
import { DefaultLeagueCheckService } from '../default-league-check.service';
import { EraEndClockService } from '../game-events/era-end-clock.service';
import { GameEventPollingService } from '../game-events/game-event-polling.service';
import { GameEventPruningClockService } from '../game-events/game-event-pruning-clock.service';
import { RandomInsightsSchedulerService } from '../insights/random-insights-scheduler.service';
import { NominationStageClockService } from '../nominations/nomination-stage-clock.service';
import { NominationsChannelCheckService } from '../nominations/nominations-channel-check.service';
import { SlashCommandRegistryService } from '../slash-commands/slash-command-registry.service';
import { StartupNotifierService } from '../startup-notifier.service';
import { ProcessExitService } from './process-exit.service';
import { SleepService } from './sleep.service';

/** How long a standby waits between attempts to take the lock. */
export const LOCK_RETRY_INTERVAL_MS = 15_000;

/**
 * How often an active machine re-checks that it still holds the lock.
 *
 * Deliberately shorter than `LOCK_RETRY_INTERVAL_MS`: if the active machine's
 * lock connection drops without killing the process, Postgres frees the lock
 * immediately and a standby can acquire it (opening its own gateway session)
 * within one retry interval. Polling on both sides can't close that window
 * entirely — a standby's retry can land right after the drop, before this
 * machine's next check fires — but keeping this interval well below the
 * retry interval shrinks the overlap to at most one health-check interval
 * instead of leaving it as large as a full retry interval. The health check
 * is one cheap query, so checking often costs little.
 */
export const LOCK_HEALTH_CHECK_INTERVAL_MS = 5_000;

/**
 * Decides which of the app's machines owns the Discord gateway session.
 *
 * Both machines run identical code; the one that wins a Postgres advisory lock
 * becomes active and does everything Discord-facing, and the other waits.
 * Discord delivers every gateway event to every connected session of an
 * unsharded bot, so two live sessions would race to answer the same slash
 * command and would post duplicate scheduled insights.
 */
@Injectable()
export class LeaderElectionService implements OnApplicationBootstrap {
  private readonly logger = new Logger(LeaderElectionService.name);
  private standbyAnnounced = false;

  constructor(
    private readonly lock: AdvisoryLockService,
    private readonly discordClient: DiscordClientService,
    private readonly commandRegistry: SlashCommandRegistryService,
    private readonly scheduler: RandomInsightsSchedulerService,
    private readonly gameEventPolling: GameEventPollingService,
    private readonly eraEndClock: EraEndClockService,
    private readonly gameEventPruningClock: GameEventPruningClockService,
    private readonly nominationStageClock: NominationStageClockService,
    private readonly startupNotifier: StartupNotifierService,
    private readonly bountiesChannelCheck: BountiesChannelCheckService,
    private readonly nominationsChannelCheck: NominationsChannelCheckService,
    private readonly defaultLeagueCheck: DefaultLeagueCheckService,
    private readonly sleep: SleepService,
    private readonly processExit: ProcessExitService,
    private readonly errorLog: ErrorLogService,
  ) {}

  /**
   * Deliberately does NOT await `run()`: Nest finishes bootstrapping and
   * `main.ts` calls `app.listen()` immediately, so the TCP health check and
   * the import-tool RPC endpoint are live on both machines regardless of
   * leadership.
   */
  onApplicationBootstrap(): void {
    void this.run().catch((error: unknown) => {
      // run()'s own loop never throws (tryAcquire and becomeActive both
      // handle their failures internally), so reaching this catch means an
      // unexpected bug. Logging alone would leave the machine passing its
      // health check forever while doing nothing — exit so Fly restarts it
      // into a clean process instead.
      this.errorLog.logError(
        this.logger,
        'Leader election loop failed; exiting',
        error,
      );
      this.processExit.exit(1);
    });
  }

  /**
   * Retries until this machine is active, then starts the health monitor.
   * Gives up once the lock is closed, because the process is shutting down.
   */
  async run(): Promise<void> {
    for (;;) {
      if (await this.lock.tryAcquire()) {
        this.logger.log('Acquired the leader lock; becoming active');
        if (await this.becomeActive()) {
          void this.monitorLock();
          return;
        }
      } else if (this.lock.isClosed()) {
        return;
      } else {
        this.announceStandby();
      }
      await this.sleep.sleep(LOCK_RETRY_INTERVAL_MS);
    }
  }

  /**
   * Watches the lock for as long as this machine is active. Losing it is
   * fatal: this process can no longer prove it is the only leader, and
   * reconciling that ambiguity is more failure-prone than letting Fly restart
   * the machine so it rejoins the election cleanly. A lock closed by shutdown
   * is not lost, so the watch then just ends.
   */
  async monitorLock(): Promise<void> {
    for (;;) {
      await this.sleep.sleep(LOCK_HEALTH_CHECK_INTERVAL_MS);
      const stillHeld = await this.lock.isStillHeld();
      // Checked after the query, so a shutdown that releases the lock while
      // the query runs is recognised too.
      if (this.lock.isClosed()) {
        return;
      }
      if (!stillHeld) {
        this.logger.error('Lost the leader lock while active; exiting');
        this.processExit.exit(1);
        return;
      }
    }
  }

  /**
   * The became-active sequence, split into two failure domains:
   *
   * A `connect()` failure is recoverable — nothing Discord-facing has
   * happened yet, so releasing the lock and retrying is safe: this service
   * calls `connect()` only after acquiring the lock.
   *
   * A failure in any step AFTER a successful `connect()` is NOT recoverable
   * the same way: the gateway session is already open. Releasing the lock and
   * looping back to `connect()` again would either throw (a `Client` cannot
   * reconnect an already-open session) or, worse, leave this machine with a
   * live unsharded gateway session while a standby also becomes active —
   * exactly the duplicate-event condition leader election exists to prevent.
   * So this treats a post-connect failure as fatal, the same way
   * `monitorLock` treats losing the lock while active: exit and let Fly
   * restart the machine into a clean process. The lock is deliberately left
   * unreleased here (as `monitorLock`'s fatal path also does) — process death
   * drops the reserved connection, which is what actually frees it.
   */
  private async becomeActive(): Promise<boolean> {
    try {
      await this.discordClient.connect();
    } catch (error) {
      this.errorLog.logError(
        this.logger,
        'Failed to connect to Discord; releasing the lock and retrying',
        error,
      );
      await this.lock.release();
      return false;
    }
    try {
      await this.commandRegistry.flush();
      this.scheduler.start();
      this.gameEventPolling.start();
      this.eraEndClock.start();
      this.gameEventPruningClock.start();
      this.nominationStageClock.start();
      await this.startupNotifier.postActiveStartupMessage();
      // Not awaited: each makes several REST calls and never rejects, so a
      // misconfigured channel is reported without delaying or failing startup.
      void this.bountiesChannelCheck.check();
      void this.nominationsChannelCheck.check();
      // Not awaited either, and never rejects: a missing default league is
      // reported without delaying or failing startup.
      void this.defaultLeagueCheck.check();
      this.logger.log('Now active');
      return true;
    } catch (error) {
      // Shutdown disconnects Discord, which can fail a step still running.
      if (this.lock.isClosed()) {
        this.errorLog.logWarn(
          this.logger,
          'Startup stopped by shutdown',
          error,
        );
        return false;
      }
      this.errorLog.logError(
        this.logger,
        'Failed to complete startup after connecting to Discord; exiting',
        error,
      );
      this.processExit.exit(1);
      return false;
    }
  }

  /** Posted once per process, not once per retry. */
  private announceStandby(): void {
    if (this.standbyAnnounced) {
      return;
    }
    this.standbyAnnounced = true;
    this.logger.log('Another machine holds the leader lock; standing by');
    void this.startupNotifier.postStandbyStartupMessage();
  }
}
