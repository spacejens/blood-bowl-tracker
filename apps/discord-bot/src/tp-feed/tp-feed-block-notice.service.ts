import { DiscordClientService } from '@blood-bowl-tracker/discord-client';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Injectable, Logger } from '@nestjs/common';
import { MessageFlags } from 'discord.js';

import { DiscordBotConfigService } from '../discord-bot-config.service';
import { TpFeedFormatterService } from './tp-feed-formatter.service';
import type { TpFeedImportFailure } from './tp-feed-import-result';

/**
 * Tells maintainers when TP starts blocking the bot and when imports
 * resume: one line each, always logged and posted to the TP feed's debug
 * channel when one is configured. The feed import queue calls it once per
 * block and once per resumption, never per failed job. A failed post is
 * logged and dropped, like the feed's other debug-channel lines.
 *
 * It also posts the failure line of an import a restart interrupted, so the
 * shutdown can wait for that post before the Discord client disconnects.
 */
@Injectable()
export class TpFeedBlockNoticeService {
  private readonly logger = new Logger(TpFeedBlockNoticeService.name);

  constructor(
    private readonly discordClient: DiscordClientService,
    private readonly config: DiscordBotConfigService,
    private readonly formatter: TpFeedFormatterService,
    private readonly errorLog: ErrorLogService,
  ) {}

  async announceBlocked(retryAt: Date, httpStatus: number): Promise<void> {
    const content = this.formatter.formatBlocked(retryAt, httpStatus);
    this.logger.warn(content);
    await this.post(content, 'Failed to post TP block/resume notice');
  }

  async announceResumed(): Promise<void> {
    const content = this.formatter.formatResumed();
    this.logger.log(content);
    await this.post(content, 'Failed to post TP block/resume notice');
  }

  /**
   * Posts a feed import a restart interrupted as its failure line, the
   * same line the feed posts for any failed import. Not logged here: the
   * import queue logs every failure itself.
   */
  async announceInterrupted(
    failure: TpFeedImportFailure,
    link: string,
  ): Promise<void> {
    await this.post(
      this.formatter.formatImportFailure(failure, link),
      `Failed to post interrupted TP feed import ${link}`,
    );
  }

  /** `failureMessage` is logged, with the channel added, when the post fails. */
  private async post(content: string, failureMessage: string): Promise<void> {
    const channelId = this.config.getTpFeedDebugDiscordChannelId();
    if (!channelId) {
      return;
    }
    try {
      await this.discordClient.sendMessage(channelId, {
        content,
        allowedMentions: { parse: [] },
        flags: [MessageFlags.SuppressEmbeds],
      });
    } catch (error) {
      this.errorLog.logError(
        this.logger,
        `${failureMessage} to channel ${channelId}`,
        error,
      );
    }
  }
}
