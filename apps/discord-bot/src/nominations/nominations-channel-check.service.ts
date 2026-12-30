import type { RequiredChannelPermissions } from '@blood-bowl-tracker/discord-client';
import { Injectable } from '@nestjs/common';
import { PermissionFlagsBits } from 'discord.js';

import { ConfiguredChannelCheckService } from '../configured-channel-check.service';
import { DiscordBotConfigService } from '../discord-bot-config.service';

const VIEW_CHANNEL = {
  flag: PermissionFlagsBits.ViewChannel,
  name: 'View Channel',
};

/**
 * What the bot needs in the nominations channel. A forum or media channel
 * calls Send Messages "Create Posts", and deleting a post deletes its thread,
 * which needs Manage Threads. A long ballot continues inside its own post,
 * which needs Send Messages in Posts.
 */
export const NOMINATIONS_CHANNEL_PERMISSIONS: RequiredChannelPermissions = {
  messages: [
    VIEW_CHANNEL,
    { flag: PermissionFlagsBits.SendMessages, name: 'Send Messages' },
  ],
  posts: [
    VIEW_CHANNEL,
    { flag: PermissionFlagsBits.SendMessages, name: 'Create Posts' },
    {
      flag: PermissionFlagsBits.SendMessagesInThreads,
      name: 'Send Messages in Posts',
    },
    { flag: PermissionFlagsBits.ManageThreads, name: 'Manage Threads' },
  ],
};

/**
 * Checks the configured nominations channel once, when this machine becomes
 * active. Posting nominations is optional, so an unset channel is no problem.
 *
 * Registered in `AppModule` next to `LeaderElectionService`, which runs it.
 */
@Injectable()
export class NominationsChannelCheckService {
  constructor(
    private readonly config: DiscordBotConfigService,
    private readonly channelCheck: ConfiguredChannelCheckService,
  ) {}

  /** Never rejects; see `ConfiguredChannelCheckService`. */
  check(): Promise<void> {
    return this.channelCheck.check({
      setting: 'NOMINATIONS_DISCORD_CHANNEL_ID',
      label: 'nominations channel',
      getChannelId: () => this.config.getNominationsDiscordChannelId(),
      permissions: NOMINATIONS_CHANNEL_PERMISSIONS,
    });
  }
}
