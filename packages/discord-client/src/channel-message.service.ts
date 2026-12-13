import { Inject, Injectable } from '@nestjs/common';
import type {
  APIMessage,
  RESTPostAPIChannelMessageJSONBody,
  RESTPostAPIChannelMessageResult,
} from 'discord.js';
import { DiscordAPIError, REST, RESTJSONErrorCodes, Routes } from 'discord.js';

import { DISCORD_BOT_TOKEN } from './discord-client.service';

/** How long a photo download may take before it is given up. */
const PHOTO_DOWNLOAD_TIMEOUT_MS = 15_000;

/**
 * An image uploaded with a message, or read back from one. A Components V2
 * message shows it by referring to `attachment://<name>`.
 */
export interface MessagePhoto {
  name: string;
  data: Buffer;
}

/**
 * Posts a channel message the bot keeps track of, deletes it again, reads
 * its photo back, and looks up which guild a channel is in, over Discord's
 * REST API. One REST client per service instance, so every call shares its
 * rate-limit tracking; no gateway session is needed. The body is the raw
 * REST shape, which is what a Components V2 message is written in.
 *
 * Errors propagate to the caller, except that a message that no longer
 * exists (Discord's "Unknown Message") counts as deleted, and as having no
 * photo.
 */
@Injectable()
export class ChannelMessageService {
  private readonly rest: REST;

  /** Guild ids by channel id, kept for the service's lifetime once known. */
  private readonly guildIds = new Map<string, string | undefined>();

  constructor(@Inject(DISCORD_BOT_TOKEN) token: string) {
    this.rest = new REST({ version: '10' }).setToken(token);
  }

  /**
   * Posts `body` to the channel and resolves to the posted message's id.
   * With a `photo`, the message is uploaded with the photo as its only file,
   * which the body can show as `attachment://<photo.name>`.
   */
  async postMessage(
    channelId: string,
    body: RESTPostAPIChannelMessageJSONBody,
    photo?: MessagePhoto,
  ): Promise<string> {
    const request =
      photo === undefined
        ? { body }
        : {
            body: {
              ...body,
              attachments: [{ id: 0, filename: photo.name }],
            },
            files: [{ name: photo.name, data: photo.data }],
          };
    const message = (await this.rest.post(
      Routes.channelMessages(channelId),
      request,
    )) as RESTPostAPIChannelMessageResult;
    return message.id;
  }

  /**
   * The message's first image attachment (content type `image/*`),
   * downloaded. Resolves `undefined` when the message no longer exists or
   * has no image attachment. Any other Discord error, and a download that
   * fails or does not answer OK, rejects.
   */
  async readPhoto(
    channelId: string,
    messageId: string,
  ): Promise<MessagePhoto | undefined> {
    let message: APIMessage;
    try {
      message = (await this.rest.get(
        Routes.channelMessage(channelId, messageId),
      )) as APIMessage;
    } catch (error) {
      if (this.isUnknownMessage(error)) {
        return undefined;
      }
      throw error;
    }
    const image = message.attachments.find(
      (attachment) => attachment.content_type?.startsWith('image/') === true,
    );
    if (image === undefined) {
      return undefined;
    }
    const response = await fetch(image.url, {
      signal: AbortSignal.timeout(PHOTO_DOWNLOAD_TIMEOUT_MS),
    });
    if (!response.ok) {
      throw new Error(
        `Downloading attachment ${image.filename} of message ${messageId} in channel ${channelId} failed with status ${response.status}`,
      );
    }
    return {
      name: image.filename,
      data: Buffer.from(await response.arrayBuffer()),
    };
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
      if (this.isUnknownMessage(error)) {
        return;
      }
      throw error;
    }
  }

  private isUnknownMessage(error: unknown): boolean {
    return (
      error instanceof DiscordAPIError &&
      error.code === RESTJSONErrorCodes.UnknownMessage
    );
  }
}
