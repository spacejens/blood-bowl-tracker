import { DiscordClientService } from '@blood-bowl-tracker/discord-client';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Injectable, Logger } from '@nestjs/common';
import { MessageFlags } from 'discord.js';

import { DiscordBotConfigService } from '../discord-bot-config.service';
import { NumberFormatterService } from '../shared/number-formatter.service';

/** Discord's limit on a message's text. */
const MAX_MESSAGE_LENGTH = 2000;

/** What a shutdown is waiting for. */
export interface TpImportShutdownWait {
  /** One line per running import, such as `/importtp of <url>`. */
  descriptions: string[];
  /** The longest the shutdown waits for them. */
  maxWaitMs: number;
}

/**
 * Tells maintainers when a restart is delayed by running TP imports, and
 * how many it interrupted once the wait ran out: one message each, always
 * logged as a warning and posted to the TP feed's debug channel when one
 * is configured. A failed post is logged and dropped, like the feed's
 * other debug-channel lines.
 */
@Injectable()
export class TpImportShutdownNoticeService {
  private readonly logger = new Logger(TpImportShutdownNoticeService.name);

  constructor(
    private readonly discordClient: DiscordClientService,
    private readonly config: DiscordBotConfigService,
    private readonly errorLog: ErrorLogService,
    private readonly numbers: NumberFormatterService,
  ) {}

  async announceWaiting({
    descriptions,
    maxWaitMs,
  }: TpImportShutdownWait): Promise<void> {
    const imports = this.numbers.counted(
      descriptions.length,
      'running TP import',
    );
    const seconds = this.numbers.count(Math.round(maxWaitMs / 1000));
    await this.announce(
      [
        `Restart delayed: waiting up to ${seconds} s for ${imports} to finish.`,
        ...descriptions.map((description) => `- ${description}`),
      ].join('\n'),
    );
  }

  async announceInterrupted(count: number): Promise<void> {
    await this.announce(
      `Restarting now: ${this.numbers.counted(count, 'TP import')} had not finished when the wait ran out.`,
    );
  }

  private async announce(text: string): Promise<void> {
    const content =
      text.length <= MAX_MESSAGE_LENGTH
        ? text
        : `${text.slice(0, MAX_MESSAGE_LENGTH - 1)}…`;
    this.logger.warn(content);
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
        `Failed to post TP import shutdown notice to channel ${channelId}`,
        error,
      );
    }
  }
}
