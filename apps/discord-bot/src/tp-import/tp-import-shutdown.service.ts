import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Injectable, Logger } from '@nestjs/common';

import { TpImportShutdownNoticeService } from './tp-import-shutdown-notice.service';

/**
 * The longest a shutdown waits for running TP imports: `fly.toml`'s
 * `kill_timeout` (300 s, Fly's maximum) less about 30 s for the bounded
 * reporting of the imports still running (at most 15 s, see below), the
 * TP feed's last lines and the nomination announcements being sent
 * (`SHUTDOWN_FEED_SETTLE_TIMEOUT_MS`, 5 s, shared) and
 * disconnecting from Discord.
 */
export const TP_IMPORT_SHUTDOWN_WAIT_MS = 270_000;

/** The longest one interrupted import's report is waited for. */
export const TP_IMPORT_INTERRUPT_TIMEOUT_MS = 10_000;

/**
 * The longest each shutdown notice (the wait, then the interruptions) is
 * waited for. With the two bounds above, a drain lasts at most 285 s; with
 * the wait for the TP feed and announcements after it, at most 290 s, inside
 * `kill_timeout`.
 * Releasing the leader lock and disconnecting from Discord come after that,
 * unbounded, so they are not part of this budget.
 */
export const TP_IMPORT_NOTICE_TIMEOUT_MS = 5_000;

/** A TP import that is running. */
export interface RunningTpImport {
  /** What is being imported, for the notices: such as `/importtp of <url>`. */
  description: string;
  /**
   * Reports the import as interrupted, resolving whether it actually was:
   * false when the import turned out to be past interrupting, such as an
   * import already delivering its result, which it waits for instead.
   * Called at most once, and only when the shutdown's wait ran out with the
   * import still registered. A rejection or a hang past
   * `TP_IMPORT_INTERRUPT_TIMEOUT_MS` is logged, and the import counted as
   * interrupted.
   */
  onInterrupted: () => Promise<boolean>;
}

/** Ends one import's registration. Releasing twice does nothing. */
export interface TpImportRegistration {
  release(): void;
}

/** One external call `drain` waits for, bounded so it can never stall it. */
interface BoundedTask<T> {
  run: () => Promise<T>;
  timeoutMs: number;
  /** Logged with the error when `run` throws or rejects. */
  failure: string;
  /** Logged as a warning when `run` outlasts `timeoutMs`. */
  timeout: string;
}

/**
 * Lets running TP imports (`/importtp` and the TP feed's) finish when the
 * bot shuts down, as far as the platform allows. Each import registers while
 * it runs and releases its registration when it ends.
 *
 * `drain`, run at shutdown, refuses new registrations and makes
 * `isShuttingDown` true from then on; a later `drain` call returns the same
 * drain. With no import running it returns at once.
 * Otherwise it starts the `TP_IMPORT_SHUTDOWN_WAIT_MS` wait for every
 * registration to be released, and meanwhile announces the wait through
 * `TpImportShutdownNoticeService`. Each import still registered when the
 * wait runs out has its `onInterrupted` report run, all together, each
 * bounded by `TP_IMPORT_INTERRUPT_TIMEOUT_MS`. Finally the notice service
 * announces how many imports were interrupted, leaving out those whose
 * report said they were not, and announcing nothing when none were. Each
 * notice is bounded by
 * `TP_IMPORT_NOTICE_TIMEOUT_MS`. A failing or hanging report or notice is
 * logged and never stops the rest, so `drain` never rejects.
 */
@Injectable()
export class TpImportShutdownService {
  private readonly logger = new Logger(TpImportShutdownService.name);
  /**
   * One holder per registration, so an object registered twice counts as
   * two imports; each holds the registered object itself, so its methods
   * keep their `this`.
   */
  private readonly running = new Set<{ entry: RunningTpImport }>();
  private draining: Promise<void> | undefined;
  private onDrained: (() => void) | undefined;

  constructor(
    private readonly notice: TpImportShutdownNoticeService,
    private readonly errorLog: ErrorLogService,
  ) {}

  /**
   * Records a running import, or refuses it with `undefined` once shutdown
   * has begun, in which case the import must not start.
   */
  register(entry: RunningTpImport): TpImportRegistration | undefined {
    if (this.draining) {
      return undefined;
    }
    const registered = { entry };
    this.running.add(registered);
    return {
      release: () => {
        this.release(registered);
      },
    };
  }

  /**
   * Whether shutdown has begun: true from the moment `drain` is first
   * called, and from then on.
   */
  isShuttingDown(): boolean {
    return this.draining !== undefined;
  }

  /** Waits for running imports at shutdown, interrupting those that outlast the wait. */
  drain(): Promise<void> {
    this.draining ??= this.drainOnce();
    return this.draining;
  }

  private async drainOnce(): Promise<void> {
    if (this.running.size === 0) {
      return;
    }
    const waited = this.waitForRunning();
    const announced = this.bounded({
      run: () =>
        this.notice.announceWaiting({
          descriptions: [...this.running].map(({ entry }) => entry.description),
          maxWaitMs: TP_IMPORT_SHUTDOWN_WAIT_MS,
        }),
      timeoutMs: TP_IMPORT_NOTICE_TIMEOUT_MS,
      failure: 'Failed to announce the wait for running TP imports',
      timeout: 'Announcing the wait for running TP imports',
    });
    await waited;
    await announced;
    const left = [...this.running];
    if (left.length === 0) {
      return;
    }
    const reports = await Promise.all(
      left.map(({ entry }) =>
        this.bounded({
          run: () => entry.onInterrupted(),
          timeoutMs: TP_IMPORT_INTERRUPT_TIMEOUT_MS,
          failure: `Failed to report the interrupted ${entry.description}`,
          timeout: `Reporting the interrupted ${entry.description}`,
        }),
      ),
    );
    // A report that failed or hung still counts: the import was running.
    const interrupted = reports.filter((report) => report !== false).length;
    if (interrupted === 0) {
      return;
    }
    await this.bounded({
      run: () => this.notice.announceInterrupted(interrupted),
      timeoutMs: TP_IMPORT_NOTICE_TIMEOUT_MS,
      failure: 'Failed to announce the interrupted TP imports',
      timeout: 'Announcing the interrupted TP imports',
    });
  }

  private release(registered: { entry: RunningTpImport }): void {
    this.running.delete(registered);
    if (this.running.size === 0) {
      this.onDrained?.();
    }
  }

  /** Resolves once no import is registered, or when the wait runs out. */
  private async waitForRunning(): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const drained = new Promise<void>((resolve) => {
      this.onDrained = resolve;
    });
    const timedOut = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, TP_IMPORT_SHUTDOWN_WAIT_MS);
    });
    try {
      await Promise.race([drained, timedOut]);
    } finally {
      clearTimeout(timer);
      this.onDrained = undefined;
    }
  }

  /**
   * Runs `task.run`, logging a failure or a hang past its bound; never
   * rejects. Resolves `task.run`'s value, or undefined when it failed or
   * hung.
   */
  private async bounded<T>(task: BoundedTask<T>): Promise<T | undefined> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timedOut = new Promise<'timedOut'>((resolve) => {
      timer = setTimeout(() => {
        resolve('timedOut');
      }, task.timeoutMs);
    });
    try {
      const outcome = await Promise.race([
        task.run().then((value) => ({ value })),
        timedOut,
      ]);
      if (outcome === 'timedOut') {
        this.logger.warn(
          `${task.timeout} did not finish within ${task.timeoutMs} ms`,
        );
        return undefined;
      }
      return outcome.value;
    } catch (error) {
      this.errorLog.logError(this.logger, task.failure, error);
      return undefined;
    } finally {
      clearTimeout(timer);
    }
  }
}
