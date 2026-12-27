import { ReplyProgressService } from '@blood-bowl-tracker/discord-client';
import type { TpImportProgress } from '@blood-bowl-tracker/import-tp-server';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Injectable, Logger } from '@nestjs/common';
import type { ChatInputCommandInteraction } from 'discord.js';

import { IMPORT_TP_PROGRESS_MESSAGE } from '../../error-messages';
import { NumberFormatterService } from '../../shared/number-formatter.service';

/** At most one progress update is sent per this many milliseconds. */
export const IMPORT_TP_PROGRESS_INTERVAL_MS = 2_000;

const STAGE_LABELS: Record<TpImportProgress['stage'], string> = {
  teams: 'Teams',
  matches: 'Matches',
};

/** One `/importtp` run's progress display. */
interface ProgressRun {
  /** The latest report per stage, in the order the stages started. */
  stages: Map<TpImportProgress['stage'], TpImportProgress>;
  lastSentAt: number | undefined;
  timer: ReturnType<typeof setTimeout> | undefined;
  /** Whether an update is being sent right now. */
  inFlight: boolean;
  /** Whether a report arrived while an update was being sent. */
  dirty: boolean;
  /** The update underway, or the last one finished. */
  sending: Promise<void>;
}

/**
 * Shows how far an `/importtp` import has got in its reply: the progress text
 * and a line per stage started (`Teams: 12/12 ✓`, `Matches: 3/22`), a finished
 * stage ticked. Updates are throttled to one per
 * `IMPORT_TP_PROGRESS_INTERVAL_MS`, always ending on the latest state, and
 * sent through `ReplyProgressService` one at a time: reports arriving during a
 * slow update leave only the latest state to send next. `settle` waits for
 * the update underway, so a progress edit never lands after the result.
 */
@Injectable()
export class ImportTpProgressService {
  private readonly logger = new Logger(ImportTpProgressService.name);
  private readonly settled = new WeakSet<ChatInputCommandInteraction>();
  private readonly runs = new WeakMap<
    ChatInputCommandInteraction,
    ProgressRun
  >();

  constructor(
    private readonly replyProgress: ReplyProgressService,
    private readonly errorLog: ErrorLogService,
    private readonly numbers: NumberFormatterService,
  ) {}

  /** Records one progress report, showing it now or once the interval is up. */
  report(
    interaction: ChatInputCommandInteraction,
    progress: TpImportProgress,
  ): void {
    if (this.settled.has(interaction)) {
      return;
    }
    const run = this.runOf(interaction);
    run.stages.set(progress.stage, progress);
    if (run.timer !== undefined) {
      return;
    }
    if (run.inFlight) {
      run.dirty = true;
      return;
    }
    this.schedule(interaction, run);
  }

  /** Sends now when the interval since the last send is up, else arms a timer. */
  private schedule(
    interaction: ChatInputCommandInteraction,
    run: ProgressRun,
  ): void {
    const wait =
      run.lastSentAt === undefined
        ? 0
        : run.lastSentAt + IMPORT_TP_PROGRESS_INTERVAL_MS - Date.now();
    if (wait <= 0) {
      this.send(interaction, run);
      return;
    }
    run.timer = setTimeout(() => {
      this.send(interaction, run);
    }, wait);
  }

  /**
   * Ends the run: drops an update still waiting for its turn and resolves
   * once the update underway has finished. Never rejects.
   */
  async settle(interaction: ChatInputCommandInteraction): Promise<void> {
    this.settled.add(interaction);
    const run = this.runs.get(interaction);
    if (run === undefined) {
      return;
    }
    clearTimeout(run.timer);
    this.runs.delete(interaction);
    await run.sending;
  }

  private runOf(interaction: ChatInputCommandInteraction): ProgressRun {
    const existing = this.runs.get(interaction);
    if (existing !== undefined) {
      return existing;
    }
    const created: ProgressRun = {
      stages: new Map(),
      lastSentAt: undefined,
      timer: undefined,
      inFlight: false,
      dirty: false,
      sending: Promise.resolve(),
    };
    this.runs.set(interaction, created);
    return created;
  }

  private send(
    interaction: ChatInputCommandInteraction,
    run: ProgressRun,
  ): void {
    run.timer = undefined;
    run.lastSentAt = Date.now();
    run.inFlight = true;
    run.dirty = false;
    run.sending = this.replyProgress
      .update(interaction, this.text(run))
      .catch((error: unknown) => {
        this.errorLog.logWarn(
          this.logger,
          'Failed to show the /importtp progress',
          error,
        );
      })
      .then(() => {
        run.inFlight = false;
        if (run.dirty && !this.settled.has(interaction)) {
          run.dirty = false;
          this.schedule(interaction, run);
        }
      });
  }

  private text(run: ProgressRun): string {
    const lines = run.stages
      .values()
      .map(
        ({ stage, done, total }) =>
          `${STAGE_LABELS[stage]}: ${this.numbers.count(done)}/${this.numbers.count(total)}${done === total ? ' ✓' : ''}`,
      )
      .toArray();
    return `${IMPORT_TP_PROGRESS_MESSAGE}\n\n${lines.join('\n')}`;
  }
}
