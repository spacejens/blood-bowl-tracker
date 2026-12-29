import { ChannelMessageService } from '@blood-bowl-tracker/discord-client';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Injectable, Logger } from '@nestjs/common';

import { DiscordBotConfigService } from '../discord-bot-config.service';

/**
 * Posts a nomination the bot failed to make or show to the debug channel, so a
 * maintainer can add it by hand without having to read the logs. Never
 * rejects: a failed post is logged and dropped.
 */
@Injectable()
export class BotNominationFailureReporterService {
  private readonly logger = new Logger(
    BotNominationFailureReporterService.name,
  );

  constructor(
    private readonly config: DiscordBotConfigService,
    private readonly channelMessages: ChannelMessageService,
    private readonly errorLog: ErrorLogService,
  ) {}

  async report(line: string): Promise<void> {
    const channelId = this.config.getDebugDiscordChannelId();
    try {
      await this.channelMessages.postMessage(channelId, {
        content: line,
        allowed_mentions: { parse: [] },
      });
    } catch (error) {
      this.errorLog.logError(
        this.logger,
        `Failed to report a nomination failure to channel ${channelId}`,
        error,
      );
    }
  }
}
