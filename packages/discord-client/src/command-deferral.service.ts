import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Injectable, Logger } from '@nestjs/common';
import type { RepliableInteraction } from 'discord.js';
import { MessageFlags } from 'discord.js';

import { AutoDeferralService } from './auto-deferral.service';

/**
 * The parts of a slash command's definition that decide how its reply is
 * deferred. `SlashCommandDefinition` extends it.
 */
export interface CommandDeferralOptions {
  name: string;
  /**
   * For a command whose `execute` can outlast Discord's 3-second window for
   * acknowledging an interaction (e.g. one that fetches from another site):
   * the dispatcher acknowledges with an ephemeral deferred reply before
   * calling `execute`, then edits that reply with `execute`'s result. The
   * reply is therefore always ephemeral, whatever flags `execute` returns.
   * A command that writes must set it too, however fast it is: without it a
   * slow run is subject to `AutoDeferralService`'s time limit, which tells the
   * user to try again while the write goes on.
   */
  deferEphemeral?: boolean;
  /**
   * For a `deferEphemeral` command: text the deferred reply shows while
   * `execute` works, in place of Discord's "thinking" indicator, until the
   * result replaces it. Sent best-effort: a failure to show it is logged as
   * a warning and never stops the command.
   */
  deferredMessage?: string;
  /**
   * For a `deferEphemeral` command: text shown in place of
   * `deferredMessage` when the command is run outside the dispatcher (the
   * `/debuginteractions` retrigger button), whose reply never falls back to
   * the channel, so a `deferredMessage` describing that fallback would
   * promise something that does not happen. That caller swaps it in before
   * deferring; omitted, it shows `deferredMessage`.
   */
  retriggerDeferredMessage?: string;
}

/**
 * Acknowledges a slash command before its `execute` runs, for a command that
 * opts into `deferEphemeral`, and then shows its `deferredMessage` while it
 * works. Shared by `DiscordClientService`'s dispatcher and any caller that
 * runs a command's `execute` outside it (the `/debuginteractions` retrigger
 * button), so both defer the same way.
 */
@Injectable()
export class CommandDeferralService {
  private readonly logger = new Logger(CommandDeferralService.name);

  constructor(
    private readonly autoDeferral: AutoDeferralService,
    private readonly errorLog: ErrorLogService,
  ) {}

  /**
   * Defers `interaction`'s reply ephemerally when `command` opts in, then
   * edits it to show the command's `deferredMessage`, if any. The interaction
   * is claimed from `AutoDeferralService` first, so a slow handler that gets
   * here late neither collides with an auto-deferral nor runs into its time
   * limit; a reply that was already deferred is not deferred again. When that
   * time limit has already passed, it rejects with a `ReplyTimeLimitError`
   * without touching the reply. A failing
   * deferral rejects, like any other failure to answer; a failing deferred
   * message is only logged as a warning, since the command's result still
   * replaces it once `execute` finishes. The stand-in interaction of a
   * `/debuginteractions` retrigger that is itself run again cannot be
   * deferred, and is left alone.
   */
  async defer(
    interaction: RepliableInteraction,
    command: CommandDeferralOptions,
  ): Promise<void> {
    if (!command.deferEphemeral || !('deferReply' in interaction)) {
      return;
    }
    await this.autoDeferral.claim(interaction);
    if (!interaction.deferred) {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    }
    if (command.deferredMessage === undefined) {
      return;
    }
    try {
      await interaction.editReply(command.deferredMessage);
    } catch (error) {
      this.errorLog.logWarn(
        this.logger,
        `Failed to send the /${command.name} deferred message`,
        error,
      );
    }
  }
}
