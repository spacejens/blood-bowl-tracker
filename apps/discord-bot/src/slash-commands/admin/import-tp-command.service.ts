import type {
  CommandReply,
  SlashCommandDefinition,
} from '@blood-bowl-tracker/discord-client';
import { ReplyProgressService } from '@blood-bowl-tracker/discord-client';
import { TpBlockedError } from '@blood-bowl-tracker/import-tp-server';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import {
  TpPageClassifierService,
  TpTournamentPathsService,
} from '@blood-bowl-tracker/tp-paths';
import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import type { ChatInputCommandInteraction } from 'discord.js';
import { ApplicationCommandOptionType, MessageFlags } from 'discord.js';

import { DiscordBotConfigService } from '../../discord-bot-config.service';
import {
  IMPORT_TP_DISABLED_MESSAGE,
  IMPORT_TP_RESTARTING_MESSAGE,
  IMPORT_TP_RETRIGGER_UNDERWAY_MESSAGE,
  IMPORT_TP_UNDERWAY_MESSAGE,
  IMPORT_TP_UNSUPPORTED_URL_MESSAGE,
} from '../../error-messages';
import type {
  TpImportOutcome,
  TpImportTarget,
} from '../../tp-import/tp-import-dispatch.service';
import { TpImportDispatchService } from '../../tp-import/tp-import-dispatch.service';
import { TpImportFailureService } from '../../tp-import/tp-import-failure.service';
import { TpImportShutdownService } from '../../tp-import/tp-import-shutdown.service';
import { SlashCommandRegistryService } from '../slash-command-registry.service';
import { ImportTpProgressService } from './import-tp-progress.service';
import { ImportTpReplyService } from './import-tp-reply.service';

/**
 * The `/importtp` slash command: imports whatever TP page a URL points to —
 * a competition, a match, a team roster or the official team list — right
 * now, so a league administrator need not wait for automatic imports, or
 * can recover when they missed something. `era` overrides era
 * auto-resolution, which is also the way to force through a competition
 * whose teams' eras cannot be reconciled.
 *
 * A match page is imported whether or not the match has been played: an
 * unplayed one is stored as a planned match.
 *
 * Classification lives in packages/tp-paths, the import dispatch in
 * `TpImportDispatchService` and the reply in `ImportTpReplyService`; this
 * service reads the options and wires the three together.
 *
 * Restricted to the `admin` role, and deferred: an import paces its TP
 * requests, so it routinely outlasts Discord's 3-second acknowledgement
 * window and can outlast the 15 minutes a reply stays editable. Once the
 * reply has expired, progress and the result go to a public channel message
 * mentioning the admin instead, which shows only the count of collected
 * errors. A `/debuginteractions` retrigger has no such fallback, hence its
 * separate `retriggerDeferredMessage`. `execute` waits for the last progress
 * update before returning, so progress never lands after the result.
 *
 * Each import is registered with `TpImportShutdownService` while it runs.
 * Once shutdown begins, new imports are refused; one still running when the
 * shutdown's wait runs out is answered with `ImportTpReplyService.interrupted`
 * and its eventual result dropped. One that finishes during the wait delivers
 * its own reply before releasing its registration, because the shutdown
 * disconnects from Discord next. A retriggered import's stand-in cannot be
 * replied to that way, so its reply shows only if the dispatcher delivers it
 * before the process ends. See docs/discord-bot/slash-commands/import-tp.md
 * "When the bot restarts".
 *
 * An import that throws is logged and answered with the unexpected-failure
 * embed (posted without the error's message if it has to go to the channel)
 * rather than Discord's generic failure reply; since the command then
 * returns normally, usage tracking records the run as a success.
 * An import TP blocks is logged as a warning and answered with the block
 * reply.
 */
@Injectable()
export class ImportTpCommandService implements OnModuleInit {
  private readonly logger = new Logger(ImportTpCommandService.name);

  constructor(
    private readonly config: DiscordBotConfigService,
    private readonly classifier: TpPageClassifierService,
    private readonly dispatch: TpImportDispatchService,
    private readonly reply: ImportTpReplyService,
    private readonly progress: ImportTpProgressService,
    private readonly failure: TpImportFailureService,
    private readonly registry: SlashCommandRegistryService,
    private readonly errorLog: ErrorLogService,
    private readonly shutdown: TpImportShutdownService,
    private readonly replyProgress: ReplyProgressService,
    private readonly tournamentPaths: TpTournamentPathsService,
  ) {}

  onModuleInit(): void {
    // Read the required TP setting now, so a missing one fails startup
    // rather than the first /importtp.
    this.config.getTpFrontendBaseUrl();
    this.registry.register(this.buildCommand());
  }

  buildCommand(): SlashCommandDefinition {
    return {
      name: 'importtp',
      description:
        'Admin: Import a TP competition, match, team or official teams page',
      restrictedRole: 'admin',
      deferEphemeral: true,
      deferredMessage: IMPORT_TP_UNDERWAY_MESSAGE,
      retriggerDeferredMessage: IMPORT_TP_RETRIGGER_UNDERWAY_MESSAGE,
      postToChannelWhenReplyExpires: true,
      options: [
        {
          name: 'url',
          description: 'The TP page to import',
          type: ApplicationCommandOptionType.String,
          required: true,
        },
        {
          name: 'era',
          description:
            'The era to import under (optional; resolved automatically when omitted)',
          type: ApplicationCommandOptionType.String,
        },
      ],
      execute: (interaction) => this.execute(interaction),
    };
  }

  async execute(
    interaction: ChatInputCommandInteraction,
  ): Promise<CommandReply> {
    if (!this.config.getTpScrapingEnabled()) {
      return {
        content: IMPORT_TP_DISABLED_MESSAGE,
        flags: MessageFlags.Ephemeral,
      };
    }
    const url = interaction.options.getString('url', true);
    const eraInput = interaction.options.getString('era')?.trim();
    const era = eraInput === '' ? undefined : eraInput;
    const page = this.classifier.classify(
      url,
      this.config.getTpFrontendBaseUrl(),
    );
    if (page.kind === 'unknown') {
      return {
        content: IMPORT_TP_UNSUPPORTED_URL_MESSAGE,
        flags: MessageFlags.Ephemeral,
      };
    }
    /** The interrupted reply, and its replacing of the reply, once interrupted. */
    let interruption:
      { reply: CommandReply; replaced: Promise<void> } | undefined;
    let delivery: Promise<void> | undefined;
    const registration = this.shutdown.register({
      description: `/importtp of ${url}`,
      onInterrupted: async () => {
        if (delivery !== undefined) {
          // The result is already on its way as the final reply; waiting for
          // it keeps the shutdown from disconnecting before it lands. Its
          // failure is the import's to report, not the interruption's.
          await delivery.catch(() => undefined);
          return false;
        }
        const interruptedReply = this.reply.interrupted(
          url,
          this.scoresPageUrlToFinish(page),
        );
        interruption = {
          reply: interruptedReply,
          replaced: (async () => {
            await this.progress.settle(interaction);
            await this.replyProgress.replace(interaction, interruptedReply);
          })(),
        };
        await interruption.replaced;
        return true;
      },
    });
    if (registration === undefined) {
      return {
        content: IMPORT_TP_RESTARTING_MESSAGE,
        flags: MessageFlags.Ephemeral,
      };
    }
    try {
      const result = await this.importAndReply({ interaction, url, page, era });
      if (interruption !== undefined) {
        // The reply already says the import was interrupted; returning the
        // same reply leaves it unchanged rather than replacing it with the
        // result. Waiting for that replacement first means the dispatcher's
        // own delivery only ever sees its settled outcome, so a replacement
        // that failed without sending is retried rather than skipped. This
        // never holds up the shutdown, which bounds the interruption's report
        // on its own and disconnects from Discord regardless.
        await interruption.replaced.catch(() => undefined);
        return interruption.reply;
      }
      if (this.shutdown.isShuttingDown()) {
        // Releasing lets the shutdown go on and disconnect from Discord, so
        // the result is delivered first rather than left to the dispatcher.
        delivery = this.replyProgress.replace(interaction, result);
        await delivery;
      }
      return result;
    } finally {
      registration.release();
    }
  }

  /**
   * The scores page an interrupted import is finished from, when its own URL
   * would not: a competition or match import may have created the
   * competition and been interrupted while backfilling its matches, and only
   * the scores page backfills all of an existing competition's completed
   * matches.
   */
  private scoresPageUrlToFinish(page: TpImportTarget): string | undefined {
    if (page.kind !== 'competition' && page.kind !== 'match') {
      return undefined;
    }
    return this.tournamentPaths.scoresFrontendUrl(
      this.config.getTpFrontendBaseUrl(),
      page.tournamentSlug,
    );
  }

  private async importAndReply({
    interaction,
    url,
    page,
    era,
  }: {
    interaction: ChatInputCommandInteraction;
    url: string;
    page: TpImportTarget;
    era: string | undefined;
  }): Promise<CommandReply> {
    let outcome: TpImportOutcome;
    try {
      outcome = await this.dispatch.dispatch({
        page: page.kind === 'match' ? { ...page, acceptUnplayed: true } : page,
        ...(era !== undefined && { era }),
        onProgress: (progress) => {
          this.progress.report(interaction, progress);
        },
      });
    } catch (error) {
      if (error instanceof TpBlockedError) {
        this.logger.warn(
          `/importtp of ${url} stopped: TP is refusing requests (HTTP ${error.httpStatus}); TP may next be tried after ${error.retryAt.toISOString()}`,
        );
        return this.reply.blocked(error.retryAt, error.httpStatus);
      }
      this.errorLog.logError(
        this.logger,
        `/importtp of ${url} failed unexpectedly`,
        error,
      );
      return this.reply.buildUnexpectedFailure(error);
    } finally {
      // The last progress edit must land before the dispatcher replaces the
      // reply with the result, or it would overwrite the result.
      await this.progress.settle(interaction);
    }
    this.logCollectedErrors(url, outcome);
    return this.reply.build(outcome);
  }

  /**
   * Logs the errors the import collected rather than threw, once per import.
   * Their messages can hold raw internal exception text, so the public
   * channel fallback shows only their count and this log holds the detail.
   */
  private logCollectedErrors(url: string, outcome: TpImportOutcome): void {
    const { errors } = this.failure.assess(outcome);
    if (errors.length === 0) {
      return;
    }
    const lines = errors.map((error) => `- ${error.label}: ${error.message}`);
    this.logger.warn(
      `/importtp of ${url} collected ${errors.length} error(s):\n${lines.join('\n')}`,
    );
  }
}
