import {
  ChannelSetupCheckService,
  type ChannelSetupResult,
  type RequiredChannelPermissions,
} from '@blood-bowl-tracker/discord-client';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Injectable, Logger } from '@nestjs/common';

import { StartupNotifierService } from './startup-notifier.service';

/** An optional channel setting to check, and what the bot needs there. */
export interface ConfiguredChannel {
  /** The environment variable that holds the channel id. */
  setting: string;
  /** What the channel is called in messages, such as `bounties channel`. */
  label: string;
  /** Reads the setting; undefined when it is unset. */
  getChannelId: () => string | undefined;
  permissions: RequiredChannelPermissions;
}

/**
 * Checks one configured channel, so a wrong setting is reported by name when
 * this machine becomes active instead of surfacing later as a failed post. A
 * problem is logged and posted to the debug channel; the bot keeps running
 * either way.
 *
 * Registered in `AppModule` next to `StartupNotifierService`, with the
 * services that use it.
 */
@Injectable()
export class ConfiguredChannelCheckService {
  private readonly logger = new Logger(ConfiguredChannelCheckService.name);

  constructor(
    private readonly channelSetupCheck: ChannelSetupCheckService,
    private readonly startupNotifier: StartupNotifierService,
    private readonly errorLog: ErrorLogService,
  ) {}

  /**
   * Never rejects: a failure to read the setting, of the check, or of posting what it found, is
   * logged and swallowed, so it can never fail startup. An unset channel is
   * not checked.
   */
  async check(channel: ConfiguredChannel): Promise<void> {
    const { setting, label, getChannelId, permissions } = channel;
    let channelId: string | undefined;
    try {
      channelId = getChannelId();
    } catch (error) {
      this.errorLog.logError(
        this.logger,
        `Failed to check the ${label}`,
        error,
      );
      return;
    }
    if (channelId === undefined) {
      return;
    }
    let result: ChannelSetupResult;
    try {
      result = await this.channelSetupCheck.check(channelId, permissions);
    } catch (error) {
      this.errorLog.logError(
        this.logger,
        `Failed to check the ${label} ${channelId}`,
        error,
      );
      return;
    }
    if (result.status === 'ok') {
      this.logger.log(
        `The ${label} ${channelId} is set up correctly (${result.type})`,
      );
      return;
    }
    const detail = this.describe(channelId, result);
    this.logger.error(`Configuration problem with ${setting}: ${detail}`);
    try {
      await this.startupNotifier.postConfigurationProblem(setting, detail);
    } catch (error) {
      this.errorLog.logError(
        this.logger,
        `Failed to post the ${label} problem to the debug channel`,
        error,
      );
    }
  }

  private describe(
    channelId: string,
    result: Exclude<ChannelSetupResult, { status: 'ok' }>,
  ): string {
    switch (result.status) {
      case 'not-found':
        return `channel ${channelId} cannot be found, or the bot cannot see it. Check the channel id, and give the bot View Channel there.`;
      case 'unsupported-type':
        return `channel ${channelId} is a ${result.type}. Use a text, announcement, forum or media channel.`;
      case 'missing-permissions':
        return `channel ${channelId} (${result.type}) lacks permissions the bot needs: ${result.missing.join(', ')}. Grant them to the bot in that channel.`;
    }
  }
}
