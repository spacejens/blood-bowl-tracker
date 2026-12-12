import { Inject, Injectable } from '@nestjs/common';
import type {
  RESTPatchAPIChannelMessageJSONBody,
  RESTPostAPIChannelMessageJSONBody,
  RESTPostAPIChannelMessageResult,
} from 'discord.js';
import { DiscordAPIError, REST, RESTJSONErrorCodes, Routes } from 'discord.js';

import { DISCORD_BOT_TOKEN } from './discord-client.service';

/**
 * Posts, edits and deletes a channel message the bot keeps track of, over
 * Discord's REST API. One REST client per service instance, so every call
 * shares its rate-limit tracking; no gateway session is needed. The body is
 * the raw REST shape, which is what a Components V2 message is written in.
 *
 * Errors propagate to the caller, except that deleting a message that no
 * longer exists (Discord's "Unknown Message") counts as deleted and editing
 * one reports `missing`.
 */
@Injectable()
export class ChannelMessageService {
  private readonly rest: REST;

  constructor(@Inject(DISCORD_BOT_TOKEN) token: string) {
    this.rest = new REST({ version: '10' }).setToken(token);
  }

  /** Posts `body` to the channel and resolves to the posted message's id. */
  async postMessage(
    channelId: string,
    body: RESTPostAPIChannelMessageJSONBody,
  ): Promise<string> {
    const message = (await this.rest.post(Routes.channelMessages(channelId), {
      body,
    })) as RESTPostAPIChannelMessageResult;
    return message.id;
  }

  /**
   * Replaces a posted message's content with `body`. A message deleted in
   * the meantime (Discord's "Unknown Message") reports `missing` rather than
   * failing, so the caller decides whether that matters. The body is sent
   * as-is, so a Components V2 message must resend its `flags` on every edit
   * and carry no `content` or `embeds`.
   */
  async editMessage(
    target: { channelId: string; messageId: string },
    body: RESTPatchAPIChannelMessageJSONBody,
  ): Promise<'edited' | 'missing'> {
    try {
      await this.rest.patch(
        Routes.channelMessage(target.channelId, target.messageId),
        { body },
      );
      return 'edited';
    } catch (error) {
      if (
        error instanceof DiscordAPIError &&
        error.code === RESTJSONErrorCodes.UnknownMessage
      ) {
        return 'missing';
      }
      throw error;
    }
  }

  async deleteMessage(channelId: string, messageId: string): Promise<void> {
    try {
      await this.rest.delete(Routes.channelMessage(channelId, messageId));
    } catch (error) {
      if (
        error instanceof DiscordAPIError &&
        error.code === RESTJSONErrorCodes.UnknownMessage
      ) {
        return;
      }
      throw error;
    }
  }
}
