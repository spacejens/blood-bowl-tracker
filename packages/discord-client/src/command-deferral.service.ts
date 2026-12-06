import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Injectable, Logger } from '@nestjs/common';
import type { RepliableInteraction } from 'discord.js';
import { MessageFlags } from 'discord.js';

/**
 * The parts of a slash command's definition that decide how its reply is
 * deferred. `SlashCommandDefinition` satisfies it; see its fields of the
 * same names.
 */
export interface CommandDeferralOptions {
  name: string;
  deferEphemeral?: boolean;
  deferredMessage?: string;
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

  constructor(private readonly errorLog: ErrorLogService) {}

  /**
   * Defers `interaction`'s reply ephemerally when `command` opts in, then
   * edits it to show the command's `deferredMessage`, if any. A failing
   * deferral rejects, like any other failure to answer; a failing deferred
   * message is only logged as a warning, since the command's result still
   * replaces it once `execute` finishes.
   */
  async defer(
    interaction: RepliableInteraction,
    command: CommandDeferralOptions,
  ): Promise<void> {
    if (!command.deferEphemeral) {
      return;
    }
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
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
