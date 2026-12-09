import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Injectable, Logger } from '@nestjs/common';

import { TpImportShutdownNoticeService } from './tp-import-shutdown-notice.service';

/**
 * The longest a shutdown waits for running TP imports: `fly.toml`'s
 * `kill_timeout` (300 s, Fly's maximum) less about 30 s for reporting the
 * imports still running and disconnecting from Discord.
 */
export const TP_IMPORT_SHUTDOWN_WAIT_MS = 270_000;

/** The longest one interrupted import's report is waited for. */
export const TP_IMPORT_INTERRUPT_TIMEOUT_MS = 10_000;

/** A TP import that is running. */
export interface RunningTpImport {
  /** What is being imported, for the notices: such as `/importtp of <url>`. */
  description: string;
  /**
   * Reports the import as interrupted. Called at most once, and only when
   * the shutdown's wait ran out with the import still registered. A
   * rejection or a hang past `TP_IMPORT_INTERRUPT_TIMEOUT_MS` is logged.
   */
  onInterrupted: () => Promise<void>;
}

/** Ends one import's registration. Releasing twice does nothing. */
export interface TpImportRegistration {
  release(): void;
}

/**
 * Lets running TP imports (`/importtp` and the TP feed's) finish when the
 * bot shuts down, as far as the platform allows. Each import registers while
 * it runs and releases its registration when it ends.
 *
 * `drain`, run once at shutdown, refuses new registrations from then on.
 * With no import running it returns at once. Otherwise it announces the
 * wait through `TpImportShutdownNoticeService` and waits up to
 * `TP_IMPORT_SHUTDOWN_WAIT_MS` for every registration to be released. Each
 * import still registered then has its `onInterrupted` report run, all
 * together, each bounded by `TP_IMPORT_INTERRUPT_TIMEOUT_MS`. A failing or
 * hanging report is logged and never stops the others. Finally the notice
 * service announces how many imports were interrupted.
 */
@Injectable()
export class TpImportShutdownService {
  private readonly logger = new Logger(TpImportShutdownService.name);
  private readonly running = new Set<RunningTpImport>();
  private shuttingDown = false;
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
    if (this.shuttingDown) {
      return undefined;
    }
    const registered = { ...entry };
    this.running.add(registered);
    return { release: () => this.release(registered) };
  }

  /** Waits for running imports at shutdown, interrupting those that outlast the wait. */
  async drain(): Promise<void> {
    this.shuttingDown = true;
    if (this.running.size === 0) {
      return;
    }
    await this.notice.announceWaiting({
      descriptions: [...this.running].map((entry) => entry.description),
      maxWaitMs: TP_IMPORT_SHUTDOWN_WAIT_MS,
    });
    await this.waitForRunning();
    const left = [...this.running];
    if (left.length === 0) {
      return;
    }
    await Promise.all(left.map((entry) => this.interrupt(entry)));
    await this.notice.announceInterrupted(left.length);
  }

  private release(entry: RunningTpImport): void {
    this.running.delete(entry);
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
    if (this.running.size === 0) {
      return;
    }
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

  private async interrupt(entry: RunningTpImport): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timedOut = new Promise<'timedOut'>((resolve) => {
      timer = setTimeout(
        () => resolve('timedOut'),
        TP_IMPORT_INTERRUPT_TIMEOUT_MS,
      );
    });
    try {
      const outcome = await Promise.race([
        entry.onInterrupted().then(() => 'reported' as const),
        timedOut,
      ]);
      if (outcome === 'timedOut') {
        this.logger.warn(
          `Reporting the interrupted ${entry.description} did not finish within ${TP_IMPORT_INTERRUPT_TIMEOUT_MS} ms`,
        );
      }
    } catch (error) {
      this.errorLog.logError(
        this.logger,
        `Failed to report the interrupted ${entry.description}`,
        error,
      );
    } finally {
      clearTimeout(timer);
    }
  }
}
