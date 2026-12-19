import type { CommandReplyOptions } from '@blood-bowl-tracker/discord-client';
import { Injectable } from '@nestjs/common';
import type { InteractionReplyOptions } from 'discord.js';
import { MessageFlags, time, TimestampStyles } from 'discord.js';

import { MAX_DESCRIPTION_LENGTH } from '../../description-limits';
import { NumberFormatterService } from '../../shared/number-formatter.service';
import { ErrorListFitService } from '../../tp-import/error-list-fit.service';
import type { TpImportOutcome } from '../../tp-import/tp-import-dispatch.service';
import type {
  TpImportAssessment,
  TpImportStatus,
} from '../../tp-import/tp-import-failure.service';
import { TpImportFailureService } from '../../tp-import/tp-import-failure.service';

/** The status line for each import status. */
const STATUS_LINES: Record<TpImportStatus, string> = {
  completed: '**Completed**',
  completedWithErrors: '**Completed with errors**',
  failed: '**Failed**',
};

/**
 * Stands in for the error message when an unexpected failure's reply is
 * posted publicly to the channel.
 */
const UNEXPECTED_FAILURE_CHANNEL_LINE =
  "The import failed unexpectedly. The details are in the bot's server log.";

/** Heads the list of every error the import reported. */
const ERRORS_HEADER = '**Errors**';

/** The status line of an import a restart interrupted. */
const INTERRUPTED_STATUS_LINE = '**Interrupted**';

/**
 * Turns a TP import outcome into `/importtp`'s ephemeral reply: one embed
 * with a status line, a bullet per stage and the stage errors, or the short
 * reply given instead when TP is blocking requests. What the status is and
 * how stages and errors are labelled is decided by `TpImportFailureService`,
 * shared with the TP feed so both agree; this service only renders it. Errors
 * that do not all fit Discord's embed limit are cut to the leading ones that
 * do, with a note counting the rest, by `ErrorListFitService`.
 *
 * Pure formatting whose only collaborators are themselves pure and
 * dependency-free, so specs may pass them real.
 */
@Injectable()
export class ImportTpReplyService {
  constructor(
    private readonly failure: TpImportFailureService,
    private readonly errorListFit: ErrorListFitService,
    private readonly numbers: NumberFormatterService,
  ) {}

  /**
   * The reply for an import outcome. When the import collected errors, its
   * `channelReply`, the version posted publicly to the channel once Discord
   * no longer lets the reply be edited, keeps the status and the stage rows
   * but replaces the errors with their count: the messages can hold raw
   * internal exception text, which the command logs on the server instead.
   */
  build(outcome: TpImportOutcome): CommandReplyOptions {
    const assessment = this.failure.assess(outcome);
    const title = `TP import: ${assessment.subject}`;
    const reply = this.reply(title, this.describe(assessment));
    if (assessment.errors.length === 0) {
      return reply;
    }
    const { flags: _flags, ...channelReply } = this.reply(
      title,
      this.describe({ ...assessment, errors: [] }) +
        this.channelErrorNote(assessment.errors.length),
    );
    return { ...reply, channelReply };
  }

  private channelErrorNote(count: number): string {
    return `\n\n${ERRORS_HEADER}\n${this.numbers.counted(count, 'error')} reported. The details are in the bot's server log.`;
  }

  /**
   * The reply for an import that threw instead of returning an outcome —
   * something the import did not collect as an error, such as the database
   * being unreachable. The command is admin-only and the reply ephemeral,
   * so showing the raw message is acceptable there. Its `channelReply`, the
   * version posted publicly to the channel once Discord no longer lets the
   * reply be edited, says only that the import failed, keeping the raw
   * message (which the command logs on the server) out of public view.
   */
  buildUnexpectedFailure(error: unknown): CommandReplyOptions {
    const message =
      error instanceof Error ? error.message || error.name : String(error);
    const { flags: _flags, ...channelReply } = this.reply(
      'TP import failed',
      `${STATUS_LINES.failed}\n\n${UNEXPECTED_FAILURE_CHANNEL_LINE}`,
    );
    return {
      ...this.reply(
        'TP import failed',
        this.withErrors(STATUS_LINES.failed, [
          `- Unexpected error: ${message}`,
        ]),
      ),
      channelReply,
    };
  }

  /**
   * The reply for an import a restart of the bot interrupted: the data
   * written so far is kept, and running the import again finishes it. Given
   * `scoresPageUrl`, the import's competition's scores page, it says to run
   * that instead: a competition already created by the interrupted run is
   * not backfilled again from its own page or one of its matches, while its
   * scores page always backfills every completed match. It holds nothing
   * private, so the channel version is the same.
   */
  interrupted(url: string, scoresPageUrl?: string): CommandReplyOptions {
    const rerun =
      scoresPageUrl === undefined
        ? 'Run `/importtp` with the same URL again to finish it.'
        : `Run \`/importtp\` with the competition's scores page, ${scoresPageUrl}, to finish it: that also imports the competition's matches the import did not reach.`;
    return this.reply(
      'TP import interrupted',
      `${INTERRUPTED_STATUS_LINE}\n\nThe bot restarted before the import of ${url} finished. Data imported so far is kept. ${rerun}`,
    );
  }

  private reply(title: string, description: string): InteractionReplyOptions {
    return {
      embeds: [
        { title, description: this.enforceDescriptionLimit(description) },
      ],
      flags: MessageFlags.Ephemeral,
    };
  }

  /**
   * The reply when TP is blocking requests: the import stopped, possibly
   * after some of its data was already written, and TP is not contacted
   * again before `retryAt`. Discord's own timestamp markup shows the time in
   * each viewer's zone; it is rounded up to the second so "after that" is
   * never early. `httpStatus` is the status TP answered: 403 for a block,
   * 429 when it kept rate-limiting.
   */
  blocked(retryAt: Date, httpStatus: number): InteractionReplyOptions {
    const at = Math.ceil(retryAt.getTime() / 1000);
    return {
      content: `TP is blocking requests (HTTP ${httpStatus}), so the import stopped and may have imported partial data. The bot sends TP nothing more until ${time(at, TimestampStyles.LongDateShortTime)} (${time(at, TimestampStyles.RelativeTime)}); try again after that.`,
      flags: MessageFlags.Ephemeral,
    };
  }

  private describe(assessment: TpImportAssessment): string {
    const head = [
      [STATUS_LINES[assessment.status], ...assessment.notes].join('\n'),
      assessment.rows.map((row) => `- ${row.label}: ${row.summary}`).join('\n'),
    ].join('\n\n');
    return this.withErrors(
      head,
      assessment.errors.map((error) => `- ${error.label}: ${error.message}`),
    );
  }

  /**
   * Appends the errors section after `head`, fitting its lines into what is
   * left of Discord's embed description limit. No errors, no section.
   */
  private withErrors(head: string, errorLines: string[]): string {
    if (errorLines.length === 0) {
      return head;
    }
    const prefix = `${head}\n\n${ERRORS_HEADER}\n`;
    const fitted = this.errorListFit.fit(
      errorLines,
      MAX_DESCRIPTION_LENGTH - prefix.length,
    );
    return `${prefix}${fitted.join('\n')}`;
  }

  /**
   * Final safety net for Discord's embed description limit, the same hard
   * truncation `DebugFilterUsageCommandService.enforceDescriptionLimit`
   * uses: the errors are already fitted, but the stage rows and notes ahead
   * of them are not.
   */
  private enforceDescriptionLimit(description: string): string {
    if (description.length <= MAX_DESCRIPTION_LENGTH) {
      return description;
    }
    return `${description.slice(0, MAX_DESCRIPTION_LENGTH - 1)}…`;
  }
}
