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
   * A reply reshaped for `editReply`: a deferred reply's visibility was
   * fixed when it was deferred and `editReply` does not take reply-only
   * flags, so only the message body is kept. A missing `content` is sent as
   * `null` so it clears text the reply showed before (such as a deferred
   * reply's underway text) instead of leaving it in place.
   */
  toEditReply(
    content: string | InteractionReplyOptions,
  ): string | InteractionEditReplyOptions {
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
   */
  toChannelMessage(
    content: string | InteractionReplyOptions,
    userId: string,
  ): InteractionReplyOptions {
    const body = typeof content === 'string' ? { content } : content;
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
