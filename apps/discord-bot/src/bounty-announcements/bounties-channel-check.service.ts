import type { RequiredChannelPermissions } from '@blood-bowl-tracker/discord-client';
import { Injectable } from '@nestjs/common';
import { PermissionFlagsBits } from 'discord.js';

import { ConfiguredChannelCheckService } from '../configured-channel-check.service';
import { DiscordBotConfigService } from '../discord-bot-config.service';

const VIEW_CHANNEL = {
  flag: PermissionFlagsBits.ViewChannel,
  name: 'View Channel',
};
const ATTACH_FILES = {
  flag: PermissionFlagsBits.AttachFiles,
  name: 'Attach Files',
};
const READ_MESSAGE_HISTORY = {
  flag: PermissionFlagsBits.ReadMessageHistory,
  name: 'Read Message History',
};

/**
 * What the bot needs in the bounties channel: posting the announcement with
 * its photo and reading the photo back from the message it replaces. A forum
 * or media channel calls Send Messages "Create Posts", and deleting a post
 * deletes its thread, which needs Manage Threads.
 */
export const BOUNTIES_CHANNEL_PERMISSIONS: RequiredChannelPermissions = {
  messages: [
    VIEW_CHANNEL,
    { flag: PermissionFlagsBits.SendMessages, name: 'Send Messages' },
    ATTACH_FILES,
    READ_MESSAGE_HISTORY,
  ],
  posts: [
    VIEW_CHANNEL,
    { flag: PermissionFlagsBits.SendMessages, name: 'Create Posts' },
    ATTACH_FILES,
    READ_MESSAGE_HISTORY,
    { flag: PermissionFlagsBits.ManageThreads, name: 'Manage Threads' },
  ],
};

/**
 * Checks the configured bounties channel once, when this machine becomes
 * active. Bounty announcements are optional, so an unset channel is no
 * problem.
 *
 * Registered in `AppModule` next to `LeaderElectionService`, which runs it.
 */
@Injectable()
export class BountiesChannelCheckService {
  constructor(
    private readonly config: DiscordBotConfigService,
    private readonly channelCheck: ConfiguredChannelCheckService,
  ) {}

  /** Never rejects; see `ConfiguredChannelCheckService`. */
  check(): Promise<void> {
    return this.channelCheck.check({
      setting: 'BOUNTIES_DISCORD_CHANNEL_ID',
      label: 'bounties channel',
      getChannelId: () => this.config.getBountiesDiscordChannelId(),
      permissions: BOUNTIES_CHANNEL_PERMISSIONS,
    });
  }
}
