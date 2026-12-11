import { Injectable } from '@nestjs/common';
import type {
  InteractionEditReplyOptions,
  InteractionReplyOptions,
  RepliableInteraction,
} from 'discord.js';
import { DiscordAPIError, MessageFlags, RESTJSONErrorCodes } from 'discord.js';

import { ChannelPostPermissionService } from './channel-post-permission.service';
import { ShareButtonService } from './share-button.service';

/** Sent in place of a restricted command's reply when the role is missing. */
const ACCESS_DENIED_MESSAGE = "You don't have permission to use this command.";

/** Discord's limit on action rows (top-level components) per message. */
const MAX_ACTION_ROWS = 5;

/** The Discord API errors meaning an interaction's reply can no longer be edited. */
const EXPIRED_REPLY_ERROR_CODES: ReadonlySet<number | string> = new Set([
  RESTJSONErrorCodes.InvalidWebhookToken,
  RESTJSONErrorCodes.UnknownWebhook,
]);

/**
 * A command's reply, optionally carrying `channelReply`: the version to post
 * instead when the reply goes to the channel because the interaction expired
 * (see `SlashCommandDefinition.postToChannelWhenReplyExpires`). It lets a
 * reply keep detail fit only for its private recipient, such as a raw error
 * message, out of a message everyone in the channel sees. Only the channel
 * post reads it; an ordinary reply or edit ignores it.
 */
export interface CommandReplyOptions extends InteractionReplyOptions {
  channelReply?: string | InteractionReplyOptions;
  /**
   * Post this reply visibly in the channel rather than privately: `toReply`
   * then adds no ephemeral flag and no share button. Per reply, so a command
   * can confirm success publicly while answering its errors privately.
   * Ignored when editing a deferred reply, and never sent to Discord.
   */
  publicReply?: boolean;
}

/** What a slash command's `execute` returns. */
export type CommandReply = string | CommandReplyOptions;

/**
 * Builds the dispatcher's own replies, reshapes a command's or component
 * handler's reply for the way it is actually delivered, and recognises when
 * Discord no longer lets an interaction's reply be edited. Pure: its only collaborators are the pure
 * `ShareButtonService` and `ChannelPostPermissionService`.
 *
 * Replies are private unless a command's reply opts into `publicReply`.
 *
 * Every reply and every edit of a deferred reply also gets a "Share
 * publicly" button, in its own action row after the reply's own rows, so
 * the user can show a private reply to the channel. It is left off in a
 * direct message (no one to share with), on a reply that already has
 * Discord's maximum of five rows, when the member's permissions show they
 * cannot post in the channel, and on the reply to a click of the share
 * button itself. When Discord sent no member permissions the button is
 * offered, and the click re-checks.
 */
@Injectable()
export class InteractionReplyShapeService {
  constructor(
    private readonly shareButton: ShareButtonService,
    private readonly postPermission: ChannelPostPermissionService,
  ) {}

  /** The ephemeral refusal sent instead of a restricted command's reply. */
  accessDenied(interaction: RepliableInteraction): InteractionReplyOptions {
    return this.toReply(ACCESS_DENIED_MESSAGE, interaction);
  }

  /**
   * A reply reshaped for `interaction.reply`: ephemeral unless it sets
   * `publicReply`, so only the user who ran the command, clicked the button or chose from the select
   * menu sees it. `MessageFlags.Ephemeral` is combined with any flags the
   * reply already carries (such as `SuppressEmbeds`) rather than replacing
   * them. The reply's `channelReply` and `publicReply` are dropped: they are
   * not Discord fields. A public reply gets no ephemeral flag and no share
   * button. The share button is appended
   * where it applies (see the class comment).
   */
  toReply(
    content: CommandReply,
    interaction: RepliableInteraction,
  ): InteractionReplyOptions {
    const reply: InteractionReplyOptions =
      typeof content === 'string'
        ? { content }
        : this.withoutCommandOnlyFields(content);
    if (typeof content !== 'string' && content.publicReply === true) {
      return reply;
    }
    // `flags` is typed as a BitFieldResolvable (number, string or bitfield),
    // but every interaction reply in this codebase sets it to a plain numeric
    // combination of MessageFlags, so it is combined as a number. The array
    // form is used only for channel messages, which never reach this method.
    const flags =
      ((reply.flags as number | undefined) ?? 0) | MessageFlags.Ephemeral;
    if (!this.offersShare(reply.components, interaction)) {
      return { ...reply, flags };
    }
    return {
      ...reply,
      flags,
      components: [...(reply.components ?? []), this.shareButton.row()],
    };
  }

  /**
   * A reply reshaped for `editReply`: a deferred reply's visibility was
   * fixed when it was deferred and `editReply` does not take reply-only
   * flags, so only the message body is kept. A missing `content` is sent as
   * `null` so it clears text the reply showed before (such as a deferred
   * reply's underway text) instead of leaving it in place. A reply's
   * `channelReply` is not part of the body, so it is dropped too. The share
   * button is appended where it applies (see the class comment), turning
   * plain text into a body that carries it.
   */
  toEditReply(
    content: CommandReply,
    interaction: RepliableInteraction,
  ): string | InteractionEditReplyOptions {
    const body: InteractionReplyOptions =
      typeof content === 'string' ? { content } : content;
    const offered = this.offersShare(body.components, interaction);
    if (typeof content === 'string' && !offered) {
      return content;
    }
    return {
      content: body.content ?? null,
      embeds: body.embeds,
      components: offered
        ? [...(body.components ?? []), this.shareButton.row()]
        : body.components,
    };
  }

  /**
   * A reply reshaped into a normal channel message, for when the
   * interaction's own reply can no longer be edited: only the message body
   * is kept (an ephemeral flag is not valid on a channel message), and the
   * text is prefixed with a mention of the invoking user, the only mention
   * allowed, so they are notified of a reply they are no longer looking at.
   * A reply carrying a `channelReply` is posted as that version instead.
   */
  toChannelMessage(
    content: CommandReply,
    userId: string,
  ): InteractionReplyOptions {
    const posted =
      typeof content === 'string' ? content : (content.channelReply ?? content);
    const body = typeof posted === 'string' ? { content: posted } : posted;
    const mention = `<@${userId}>`;
    return {
      content: body.content ? `${mention} ${body.content}` : mention,
      embeds: body.embeds,
      components: body.components,
      allowedMentions: { users: [userId] },
    };
  }

  /**
   * Whether an `editReply` failure means the interaction's token no longer
   * works: Discord honours it for 15 minutes after the interaction, after
   * which the reply's webhook answers as an invalid token or as unknown.
   */
  isReplyExpired(error: unknown): boolean {
    return (
      error instanceof DiscordAPIError &&
      EXPIRED_REPLY_ERROR_CODES.has(error.code)
    );
  }

  /**
   * Whether `reply` wants the share button but has all five action rows in
   * use, so the button cannot go on it. The reply is then offered for sharing
   * through a separate private message instead (see
   * `ShareReplyService.offerPrompt`).
   */
  needsSharePrompt(
    reply: CommandReply,
    interaction: RepliableInteraction,
  ): boolean {
    return (
      typeof reply !== 'string' &&
      reply.publicReply !== true &&
      this.wantsShare(interaction) &&
      (reply.components?.length ?? 0) >= MAX_ACTION_ROWS
    );
  }

  /** Whether the share button goes on a reply with these `components`. */
  private offersShare(
    components: InteractionReplyOptions['components'],
    interaction: RepliableInteraction,
  ): boolean {
    return (
      this.wantsShare(interaction) &&
      (components?.length ?? 0) < MAX_ACTION_ROWS
    );
  }

  /**
   * Whether a reply to `interaction` should be shareable at all: in a guild,
   * not the answer to a share click, and the member not known to be unable to
   * post in the channel.
   */
  private wantsShare(interaction: RepliableInteraction): boolean {
    if (!interaction.guildId || this.shareButton.isShareClick(interaction)) {
      return false;
    }
    return this.postPermission.memberPermission(interaction) !== 'denied';
  }

  private withoutCommandOnlyFields(
    content: CommandReplyOptions,
  ): InteractionReplyOptions {
    const {
      channelReply: _channelReply,
      publicReply: _publicReply,
      ...reply
    } = content;
    return reply;
  }
}
