import { Inject, Injectable } from '@nestjs/common';
import type { Channel, GuildChannel } from 'discord.js';
import {
  ChannelType,
  Client,
  DiscordAPIError,
  RESTJSONErrorCodes,
} from 'discord.js';

import { DISCORD_GATEWAY_CLIENT } from './gateway-client';

/** A permission a channel needs the bot to hold, and how to name it when missing. */
export interface ChannelPermission {
  flag: bigint;
  name: string;
}

/** The permissions the bot needs, per kind of channel it may be pointed at. */
export interface RequiredChannelPermissions {
  /** In a text or announcement channel. */
  messages: readonly ChannelPermission[];
  /** In a forum or media channel, which holds posts instead of messages. */
  posts: readonly ChannelPermission[];
}

/**
 * What a channel setup check found. `type` is a human-readable label for the
 * channel's type, such as `text channel` or `voice channel`; `missing` names the
 * missing permissions in the order they were required.
 */
export type ChannelSetupResult =
  | { status: 'ok'; type: string }
  | { status: 'not-found' }
  | { status: 'unsupported-type'; type: string }
  | { status: 'missing-permissions'; type: string; missing: string[] };

/**
 * Discord's answers to fetching a channel that mean the id leads nowhere the
 * bot can see: no such channel, a channel the bot has no access to, or an id
 * that is not a valid snowflake at all.
 */
const NOT_FOUND_CODES: ReadonlySet<number | string> = new Set([
  RESTJSONErrorCodes.UnknownChannel,
  RESTJSONErrorCodes.MissingAccess,
  RESTJSONErrorCodes.InvalidFormBodyOrContentType,
]);

/** Human-readable labels for the channel types a setup check may report. */
const CHANNEL_TYPE_LABELS: ReadonlyMap<ChannelType, string> = new Map([
  [ChannelType.GuildText, 'text channel'],
  [ChannelType.GuildVoice, 'voice channel'],
  [ChannelType.GuildCategory, 'category'],
  [ChannelType.GuildAnnouncement, 'announcement channel'],
  [ChannelType.GuildForum, 'forum channel'],
  [ChannelType.GuildMedia, 'media channel'],
  [ChannelType.GuildStageVoice, 'stage channel'],
  [ChannelType.DM, 'direct message'],
  [ChannelType.PublicThread, 'thread'],
  [ChannelType.PrivateThread, 'thread'],
  [ChannelType.AnnouncementThread, 'thread'],
]);

/**
 * Checks that a configured channel is one the bot can post in: that it
 * exists and is visible, is a text, announcement, forum or media channel, and
 * that the bot holds the permissions the caller requires for that kind of
 * channel. Reads through the gateway client, so it only works once
 * `DiscordClientService.connect()` has succeeded. The caller supplies the
 * permissions, so this package knows nothing about what the channel is for.
 *
 * Any failure other than "channel not found" propagates to the caller.
 */
@Injectable()
export class ChannelSetupCheckService {
  constructor(
    @Inject(DISCORD_GATEWAY_CLIENT) private readonly client: Client,
  ) {}

  async check(
    channelId: string,
    required: RequiredChannelPermissions,
  ): Promise<ChannelSetupResult> {
    const channel = await this.fetchChannel(channelId);
    if (channel === null) {
      return { status: 'not-found' };
    }
    switch (channel.type) {
      case ChannelType.GuildText:
      case ChannelType.GuildAnnouncement:
        return this.checkPermissions(channel, required.messages);
      case ChannelType.GuildForum:
      case ChannelType.GuildMedia:
        return this.checkPermissions(channel, required.posts);
      // The default also catches a type Discord sends that this discord.js
      // version does not know.
      case ChannelType.GuildVoice:
      case ChannelType.GuildStageVoice:
      case ChannelType.GuildCategory:
      case ChannelType.DM:
      case ChannelType.GroupDM:
      case ChannelType.PublicThread:
      case ChannelType.PrivateThread:
      case ChannelType.AnnouncementThread:
      default:
        return {
          status: 'unsupported-type',
          type: this.describeType(channel.type),
        };
    }
  }

  private describeType(type: ChannelType): string {
    return CHANNEL_TYPE_LABELS.get(type) ?? `channel of unknown type ${type}`;
  }

  /** The channel, or `null` when Discord says the bot cannot reach it. */
  private async fetchChannel(channelId: string): Promise<Channel | null> {
    try {
      return await this.client.channels.fetch(channelId);
    } catch (error) {
      if (error instanceof DiscordAPIError && NOT_FOUND_CODES.has(error.code)) {
        return null;
      }
      throw error;
    }
  }

  private async checkPermissions(
    channel: GuildChannel,
    needed: readonly ChannelPermission[],
  ): Promise<ChannelSetupResult> {
    const type = this.describeType(channel.type);
    const me =
      channel.guild.members.me ?? (await channel.guild.members.fetchMe());
    const granted = channel.permissionsFor(me);
    const missing = needed
      .filter((permission) => !granted.has(permission.flag))
      .map((permission) => permission.name);
    return missing.length === 0
      ? { status: 'ok', type }
      : { status: 'missing-permissions', type, missing };
  }
}
