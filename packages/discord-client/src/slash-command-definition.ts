import type {
  ApplicationCommandOptionChoiceData,
  ApplicationCommandOptionData,
  AutocompleteInteraction,
  ChatInputCommandInteraction,
} from 'discord.js';

import type { CommandDeferralOptions } from './command-deferral.service';
import type { CommandReply } from './interaction-reply-shape.service';

/** Which configured role a restricted command requires. */
export type RestrictedRole = 'debug' | 'admin';

/**
 * `execute` should read only `interaction.options` and return its reply
 * rather than calling `interaction.reply()` itself — replying, logging and
 * notifying interaction-handled listeners all happen in the dispatcher,
 * after `execute` returns.
 * Every reply is sent ephemerally, visible only to the invoking user (see
 * `InteractionReplyShapeService.toReply`), so `execute` need not set
 * `MessageFlags.Ephemeral` itself. In a guild the reply also carries a "Share
 * publicly" button (see `InteractionReplyShapeService`).
 * `apps/discord-bot`'s `/debuginteractions` retrigger button relies on this:
 * it calls a registered `execute` directly with a minimal fabricated
 * interaction exposing only `options`, bypassing the dispatcher entirely. A
 * command that reads `.user`, `.member`, `.guild` or `.channel` would throw
 * when retriggered, so one that needs them sets `actsAsInvoker`, which rules
 * retriggering out. The one exception is handing the interaction to
 * `ReplyProgressService` (`update` or `replace`): on the retrigger's stand-in
 * that does nothing harmful.
 */
export interface SlashCommandDefinition extends CommandDeferralOptions {
  description: string;
  options?: ApplicationCommandOptionData[];
  /**
   * Opt in to one of the deployment's role restrictions: when the named
   * role kind has a role id configured, only a guild member holding it may
   * run this command, and anyone else — including anyone invoking it in a
   * DM, where there is no guild role to check — gets an ephemeral refusal
   * instead. A role kind with no configured id leaves the command open.
   * Deliberately an explicit per-command setting rather than a name-prefix
   * rule, so the naming convention and the access rule stay independent.
   */
  restrictedRole?: RestrictedRole;
  /**
   * Whether `execute` acts in the name of the user who ran the command, or
   * on what that user may do. Such a command may read `.user` and `.member`,
   * and `/debuginteractions` refuses to run it again.
   */
  actsAsInvoker?: boolean;
  // `deferEphemeral`, `deferredMessage` and `retriggerDeferredMessage` come
  // from `CommandDeferralOptions`. A command that writes must set
  // `deferEphemeral`, not only a slow one: it has no reply time limit, which
  // could otherwise report a failure for a write that succeeds.
  /**
   * For a `deferEphemeral` command whose `execute` can outlast the 15
   * minutes Discord honours an interaction's token for: when the final edit
   * of the deferred reply fails because the token has expired, the reply is
   * posted as a normal message in the interaction's channel instead,
   * mentioning the invoking user so they are notified. That message is
   * public, visible to everyone in the channel, unlike the ephemeral reply
   * it replaces. Applies to the generic failure reply too. The mention is
   * prefixed to the reply's text, so a plain-text reply close to Discord's
   * 2000-character limit may no longer fit; that post then fails and the
   * reply is lost, with only the failure logged. A reply carrying a
   * `channelReply` (see `CommandReplyOptions`) is posted as that version
   * instead, so detail meant only for the invoking user stays private.
   * Progress shown through `ReplyProgressService` moves to one channel
   * message the same way once the token expires. The reply then deletes
   * that progress message and is posted as a new channel message mentioning
   * the user, so they are notified.
   */
  postToChannelWhenReplyExpires?: boolean;
  execute: (interaction: ChatInputCommandInteraction) => Promise<CommandReply>;
  autocomplete?: (
    interaction: AutocompleteInteraction,
  ) => Promise<ApplicationCommandOptionChoiceData[]>;
}
