import {
  ChannelSetupCheckService,
  type ChannelSetupResult,
  type RequiredChannelPermissions,
} from '@blood-bowl-tracker/discord-client';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Injectable, Logger } from '@nestjs/common';
import { PermissionFlagsBits } from 'discord.js';

import { DiscordBotConfigService } from '../discord-bot-config.service';
import { StartupNotifierService } from '../startup-notifier.service';

const SETTING = 'BOUNTIES_DISCORD_CHANNEL_ID';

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
 * active, so a wrong `BOUNTIES_DISCORD_CHANNEL_ID` is reported by name
 * instead of surfacing later as a failed announcement. A problem is logged
 * and posted to the startup channel; the bot keeps running either way.
 *
 * Registered in `AppModule` next to `StartupNotifierService` and
 * `LeaderElectionService`, which it is used with.
 */
@Injectable()
export class BountiesChannelCheckService {
  private readonly logger = new Logger(BountiesChannelCheckService.name);

  constructor(
    private readonly config: DiscordBotConfigService,
    private readonly channelSetupCheck: ChannelSetupCheckService,
    private readonly startupNotifier: StartupNotifierService,
    private readonly errorLog: ErrorLogService,
  ) {}

  /**
   * Never rejects: a failure of the check, or of posting what it found, is
   * logged and swallowed, so it can never fail startup. An unset channel is
   * not checked, since bounty announcements are optional.
   */
  async check(): Promise<void> {
    let channelId: string | undefined;
    try {
      channelId = this.config.getBountiesDiscordChannelId();
    } catch (error) {
      this.errorLog.logError(
        this.logger,
        'Failed to check the bounties channel',
        error,
      );
      return;
    }
    if (channelId === undefined) {
      return;
    }
    let result: ChannelSetupResult;
    try {
      result = await this.channelSetupCheck.check(
        channelId,
        BOUNTIES_CHANNEL_PERMISSIONS,
      );
    } catch (error) {
      this.errorLog.logError(
        this.logger,
        `Failed to check bounties channel ${channelId}`,
        error,
      );
      return;
    }
    if (result.status === 'ok') {
      this.logger.log(
        `Bounties channel ${channelId} is set up correctly (${result.type})`,
      );
      return;
    }
    await this.report(this.describe(channelId, result));
  }

  private async report(detail: string): Promise<void> {
    this.logger.error(`Configuration problem with ${SETTING}: ${detail}`);
    try {
      await this.startupNotifier.postConfigurationProblem(SETTING, detail);
    } catch (error) {
      this.errorLog.logError(
        this.logger,
        'Failed to post the bounties channel problem to the startup channel',
        error,
      );
    }
  }

  /** The fallback label names a raw type number, which reads as "of", not "a". */
  private describeKind(type: string): string {
    return type.startsWith('channel type') ? `is of ${type}` : `is a ${type}`;
  }

  private describe(
    channelId: string,
    result: Exclude<ChannelSetupResult, { status: 'ok' }>,
  ): string {
    switch (result.status) {
      case 'not-found':
        return `channel ${channelId} cannot be found, or the bot cannot see it. Check the channel id, and give the bot View Channel there.`;
      case 'unsupported-type':
        return `channel ${channelId} ${this.describeKind(result.type)}. Use a text, announcement, forum or media channel.`;
      case 'missing-permissions':
        return `channel ${channelId} (${result.type}) lacks permissions the bot needs: ${result.missing.join(', ')}. Grant them to the bot in that channel.`;
    }
  }
}
