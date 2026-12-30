import { ChannelMessageService } from '@blood-bowl-tracker/discord-client';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Injectable, Logger } from '@nestjs/common';

import { DiscordBotConfigService } from '../discord-bot-config.service';

/**
 * Posts a line about nominations or voting that a maintainer or league
 * administrator should know of to the debug channel. Never rejects: a failed
 * post is logged, with the line so that it can still be read there, and not
 * tried again.
 */
@Injectable()
export class NominationDebugReporterService {
  private readonly logger = new Logger(NominationDebugReporterService.name);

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
        `Failed to report to the debug channel ${channelId}; the dropped line was: ${line}`,
        error,
      );
    }
  }
}
