import { ReplyProgressService } from '@blood-bowl-tracker/discord-client';
import type { TpImportProgress } from '@blood-bowl-tracker/import-tp-live';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Injectable, Logger } from '@nestjs/common';
import type { ChatInputCommandInteraction } from 'discord.js';

import { IMPORT_TP_UNDERWAY_MESSAGE } from '../../error-messages';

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
  /** The chain of updates sent, so each waits for the one before it. */
  sending: Promise<void>;
}

/**
 * Shows how far an `/importtp` import has got in its reply: the underway text
 * and a line per stage started (`Teams: 12/12 ✓`, `Matches: 3/22`), a finished
 * stage ticked. Updates are throttled to one per
 * `IMPORT_TP_PROGRESS_INTERVAL_MS`, always ending on the latest state, and
 * sent one after another through `ReplyProgressService`. `settle` waits for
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
    const wait =
      run.lastSentAt === undefined
        ? 0
        : run.lastSentAt + IMPORT_TP_PROGRESS_INTERVAL_MS - Date.now();
    if (wait <= 0) {
      this.send(interaction, run);
      return;
    }
    run.timer = setTimeout(() => this.send(interaction, run), wait);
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
    const content = this.text(run);
    run.sending = run.sending
      .then(() => this.replyProgress.update(interaction, content))
      .catch((error: unknown) =>
        this.errorLog.logWarn(
          this.logger,
          'Failed to show the /importtp progress',
          error,
        ),
      );
  }

  private text(run: ProgressRun): string {
    const lines = [...run.stages.values()].map(
      ({ stage, done, total }) =>
        `${STAGE_LABELS[stage]}: ${done}/${total}${done === total ? ' ✓' : ''}`,
    );
    return `${IMPORT_TP_UNDERWAY_MESSAGE}\n\n${lines.join('\n')}`;
  }
}
