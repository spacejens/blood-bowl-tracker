import { Injectable } from '@nestjs/common';
import type {
  InteractionEditReplyOptions,
  InteractionReplyOptions,
} from 'discord.js';
import { DiscordAPIError, MessageFlags, RESTJSONErrorCodes } from 'discord.js';

/** Sent in place of a restricted command's reply when the role is missing. */
const ACCESS_DENIED_MESSAGE = "You don't have permission to use this command.";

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
}

/** What a slash command's `execute` returns. */
export type CommandReply = string | CommandReplyOptions;

/**
 * Builds the dispatcher's own replies, reshapes a command's or component
 * handler's reply for the way it is actually delivered, and recognises when Discord no longer lets an
 * interaction's reply be edited. Pure and dependency-free.
 */
@Injectable()
export class InteractionReplyShapeService {
  /** The ephemeral refusal sent instead of a restricted command's reply. */
  accessDenied(): InteractionReplyOptions {
    return {
      content: ACCESS_DENIED_MESSAGE,
      flags: MessageFlags.Ephemeral,
    };
  }

  /**
   * A reply reshaped for `interaction.reply`: always ephemeral, so only the
   * user who ran the command, clicked the button or chose from the select
   * menu sees it. `MessageFlags.Ephemeral` is combined with any flags the
   * reply already carries (such as `SuppressEmbeds`) rather than replacing
   * them. The reply's `channelReply` is dropped: it is not a Discord field
   * and is read only by the channel post.
   */
  toReply(content: CommandReply): InteractionReplyOptions {
    if (typeof content === 'string') {
      return { content, flags: MessageFlags.Ephemeral };
    }
    const { channelReply: _channelReply, ...reply } = content;
    // `flags` is typed as a BitFieldResolvable (number, string or bitfield),
    // but every interaction reply in this codebase sets it to a plain numeric
    // combination of MessageFlags, so it is combined as a number. The array
    // form is used only for channel messages, which never reach this method.
    const flags =
      ((reply.flags as number | undefined) ?? 0) | MessageFlags.Ephemeral;
    return { ...reply, flags };
  }

  /**
   * A reply reshaped for `editReply`: a deferred reply's visibility was
   * fixed when it was deferred and `editReply` does not take reply-only
   * flags, so only the message body is kept. A missing `content` is sent as
   * `null` so it clears text the reply showed before (such as a deferred
   * reply's underway text) instead of leaving it in place. A reply's
   * `channelReply` is not part of the body, so it is dropped too.
   */
  toEditReply(content: CommandReply): string | InteractionEditReplyOptions {
    if (typeof content === 'string') {
      return content;
    }
    return {
      content: content.content ?? null,
      embeds: content.embeds,
      components: content.components,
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
}
