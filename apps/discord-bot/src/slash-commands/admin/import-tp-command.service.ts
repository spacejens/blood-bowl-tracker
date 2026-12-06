import type { SlashCommandDefinition } from '@blood-bowl-tracker/discord-client';
import { TpBlockedError } from '@blood-bowl-tracker/import-tp-live';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { TpPageClassifierService } from '@blood-bowl-tracker/tp-paths';
import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import type {
  ChatInputCommandInteraction,
  InteractionReplyOptions,
} from 'discord.js';
import { ApplicationCommandOptionType, MessageFlags } from 'discord.js';

import { DiscordBotConfigService } from '../../discord-bot-config.service';
import {
  IMPORT_TP_DISABLED_MESSAGE,
  IMPORT_TP_UNDERWAY_MESSAGE,
  IMPORT_TP_UNSUPPORTED_URL_MESSAGE,
} from '../../error-messages';
import type { TpImportOutcome } from '../../tp-import/tp-import-dispatch.service';
import { TpImportDispatchService } from '../../tp-import/tp-import-dispatch.service';
import { SlashCommandRegistryService } from '../slash-command-registry.service';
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
 * 15 minutes Discord lets an interaction's reply be edited. The command
 * therefore acknowledges at once, then replies privately that the import is
 * underway, and delivers the result by editing that reply, or, once Discord
 * no longer allows that, as a new message in the channel mentioning the
 * admin. `era` overrides era auto-resolution, which is also the way to
 * force through a competition whose teams' eras cannot be reconciled.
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
 * Classification lives in packages/tp-paths, the import dispatch in
 * `TpImportDispatchService` and the reply in `ImportTpReplyService`; this
 * service only reads the options and wires the three together.
 *
 * An import that throws — rather than collecting its problems as errors —
 * is logged and answered with `ImportTpReplyService`'s unexpected-failure
 * embed showing the error, instead of Discord's generic failure reply.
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
    private readonly registry: SlashCommandRegistryService,
    private readonly errorLog: ErrorLogService,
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
  ): Promise<string | InteractionReplyOptions> {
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
    await this.replyUnderway(interaction);
    let outcome: TpImportOutcome;
    try {
      outcome = await this.dispatch.dispatch({ page, era });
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
    }
    return this.reply.build(outcome);
  }

  /**
   * Edits the deferred reply to say the import is underway. Best-effort: a
   * failure is logged and the import carries on, since the result is still
   * delivered when it finishes. A `/debuginteractions` retrigger passes an
   * interaction exposing only `options`, so there this always fails and
   * only the result is shown.
   */
  private async replyUnderway(
    interaction: ChatInputCommandInteraction,
  ): Promise<void> {
    try {
      await interaction.editReply(IMPORT_TP_UNDERWAY_MESSAGE);
    } catch (error) {
      this.errorLog.logWarn(
        this.logger,
        'Failed to send the /importtp underway reply',
        error,
      );
    }
  }
}
