import type {
  CommandReply,
  SlashCommandDefinition,
} from '@blood-bowl-tracker/discord-client';
import { ReplyProgressService } from '@blood-bowl-tracker/discord-client';
import { TpBlockedError } from '@blood-bowl-tracker/import-tp-live';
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
 * can recover when they missed something.
 *
 * Restricted to the deployment's `admin` role, and deferred: an import
 * fetches from TP with deliberate pacing between requests, so it routinely
 * outlasts Discord's 3-second acknowledgement window, and can outlast the
 * 15 minutes Discord lets an interaction's reply be edited. The dispatcher
 * therefore acknowledges at once and replies privately that the import is
 * underway (the command's `deferredMessage`), and the result replaces that
 * reply, or, once Discord no longer allows that, is posted as a new message
 * in the channel mentioning the admin, visible to everyone there. A
 * `/debuginteractions` retrigger has no such fallback, so it shows the
 * `retriggerDeferredMessage` instead, which does not promise one. `era`
 * overrides era auto-resolution, which is also the way to force through a
 * competition whose teams' eras cannot be reconciled.
 *
 * While a competition import (or a match import backfilling its new
 * competition) runs, `ImportTpProgressService` replaces the underway text
 * with per-stage progress lines; `execute` waits for the last progress update
 * before returning, so it never lands after the result. Once the reply
 * expires, progress moves to the channel message the result later replaces.
 *
 * When TP is blocking requests with a 403 the import stops at once, before
 * contacting TP at all during the back-off, and the reply says so and when
 * TP is next contacted. A 429 instead pauses the import, which waits and
 * retries; only once it gives up does the reply say TP is blocking.
 *
 * The command stays registered when `TP_SCRAPING_ENABLED` is false, but then
 * replies privately that TP scraping is disabled, before classifying the URL
 * or contacting TP.
 *
 * Errors the import collects rather than throws are logged on the server
 * too, and a public channel fallback shows only their count.
 *
 * Each import is registered with `TpImportShutdownService` while it runs.
 * Once the bot has begun shutting down, the command refuses to start an
 * import and replies privately that the bot is restarting. An import
 * still running when the shutdown's wait runs out is reported at once:
 * its progress display is settled and the reply is replaced (or, once
 * Discord no longer allows that, posted to the channel) with
 * `ImportTpReplyService.interrupted`, which points a competition or match
 * import to its competition's scores page to finish it. The import's
 * eventual result is then dropped: `execute` returns that same
 * interrupted reply, once replacing the reply with it has settled. A `/debuginteractions` retrigger's stand-in cannot
 * be replied to that way, so it shows the interrupted reply only if the
 * import ends before the process does. An import that ends while the
 * shutdown waits delivers its reply itself (`ReplyProgressService.replace`,
 * with the same channel fallback) before releasing its registration, since
 * the shutdown then goes on to disconnect from Discord; the dispatcher's
 * own delivery of the returned reply then edits the reply again, and,
 * once it has expired, posts to the channel only when that delivery failed
 * without sending a channel message; this is no longer covered by the
 * shutdown's wait. A retriggered import is excepted:
 * its stand-in cannot be replied to that way, so its result shows only if
 * the dispatcher delivers it before the process ends. Once that delivery
 * has begun, the wait running out no longer reports the import as
 * interrupted, and waits for the delivery to finish instead.
 *
 * Classification lives in packages/tp-paths, the import dispatch in
 * `TpImportDispatchService` and the reply in `ImportTpReplyService`; this
 * service only reads the options and wires the three together.
 *
 * An import that throws — rather than collecting its problems as errors —
 * is logged and answered with `ImportTpReplyService`'s unexpected-failure
 * embed showing the error, instead of Discord's generic failure reply.
 * Should that embed have to be posted publicly to the channel, it is posted
 * without the error's message (see `buildUnexpectedFailure`).
 * Because the command then returns normally, usage tracking records such a
 * run as a success.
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
    const era = interaction.options.getString('era')?.trim() || undefined;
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
   * the scores page backfills an existing competition's matches.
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
        page,
        era,
        onProgress: (progress) => this.progress.report(interaction, progress),
      });
    } catch (error) {
      if (error instanceof TpBlockedError) {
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
