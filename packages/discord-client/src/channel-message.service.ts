import { Inject, Injectable } from '@nestjs/common';
import type {
  RESTPostAPIChannelMessageJSONBody,
  RESTPostAPIChannelMessageResult,
} from 'discord.js';
import { DiscordAPIError, REST, RESTJSONErrorCodes, Routes } from 'discord.js';

import { DISCORD_BOT_TOKEN } from './discord-client.service';

/**
 * Posts a channel message the bot keeps track of, deletes it again, and looks
 * up which guild a channel is in, over Discord's REST API. One REST client per
 * service instance, so every call shares its rate-limit tracking; no gateway
 * session is needed. The body is the raw REST shape, which is what a
 * Components V2 message is written in.
 *
 * Errors propagate to the caller, except that deleting a message that no
 * longer exists (Discord's "Unknown Message") counts as deleted.
 */
@Injectable()
export class ChannelMessageService {
  private readonly rest: REST;

  /** Guild ids by channel id, kept for the service's lifetime once known. */
  private readonly guildIds = new Map<string, string | undefined>();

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
   * The id of the guild the channel belongs to, `undefined` for a channel
   * outside any guild. Asked of Discord once per channel; a successful
   * answer is remembered, a failure propagates and is not, so the next call
   * asks again.
   */
  async findGuildId(channelId: string): Promise<string | undefined> {
    if (this.guildIds.has(channelId)) {
      return this.guildIds.get(channelId);
    }
    const channel = (await this.rest.get(Routes.channel(channelId))) as {
      guild_id?: string;
    };
    this.guildIds.set(channelId, channel.guild_id);
    return channel.guild_id;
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
