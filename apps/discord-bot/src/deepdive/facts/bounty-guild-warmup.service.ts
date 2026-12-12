import { ChannelMessageService } from '@blood-bowl-tracker/discord-client';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import type { OnApplicationBootstrap } from '@nestjs/common';
import { Injectable, Logger } from '@nestjs/common';

import { DiscordBotConfigService } from '../../discord-bot-config.service';

/**
 * Looks up the bounties channel's guild as soon as the bot has started, so
 * `ChannelMessageService` has it cached before the first player deepdive
 * needs a bounty link. A guild never changes, so one successful lookup serves
 * for the rest of the run.
 *
 * Starting the lookup never holds up startup and a failure is only logged:
 * the deepdive asks again, under its own time limit, until a lookup succeeds.
 */
@Injectable()
export class BountyGuildWarmupService implements OnApplicationBootstrap {
  private readonly logger = new Logger(BountyGuildWarmupService.name);

  constructor(
    private readonly config: DiscordBotConfigService,
    private readonly channelMessages: ChannelMessageService,
    private readonly errorLog: ErrorLogService,
  ) {}

  onApplicationBootstrap(): void {
    void this.warm();
  }

  /** Never rejects; resolves once the lookup has finished or failed. */
  async warm(): Promise<void> {
    const channelId = this.config.getBountiesDiscordChannelId();
    if (channelId === undefined) {
      return;
    }
    try {
      await this.channelMessages.findGuildId(channelId);
    } catch (error) {
      this.errorLog.logError(
        this.logger,
        `Failed to look up the guild of bounties channel ${channelId} at startup`,
        error,
      );
    }
  }
}
