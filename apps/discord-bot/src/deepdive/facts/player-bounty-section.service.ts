import { ChannelMessageService } from '@blood-bowl-tracker/discord-client';
import type { DeepdiveBounty } from '@blood-bowl-tracker/game-data-queries';
import { BountiesQueriesService } from '@blood-bowl-tracker/game-data-queries';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Injectable, Logger } from '@nestjs/common';

import { DatabaseTimeoutService } from '../../database-timeout.service';
import { DiscordBotConfigService } from '../../discord-bot-config.service';
import type { BountyChannel } from './player-bounty-line.service';
import { PlayerBountyLineService } from './player-bounty-line.service';

/**
 * How long to wait for Discord's answer about the channel's guild. The reply
 * has to land inside Discord's ~3 second window and the REST client alone
 * waits far longer, so a slow answer is given up on early.
 */
const GUILD_LOOKUP_TIMEOUT_MS = 800;

/** Stands in for a guild lookup that took too long. */
const TIMED_OUT = null;

/**
 * Gathers what the player deepdive's bounty line needs and builds it.
 *
 * The line is supplementary, like the unspent SPP line, so this never
 * rejects: a timed-out or failed bounty lookup is logged and leaves the line
 * out, and a failed or timed-out guild lookup is logged and leaves the line
 * unlinked.
 * Discord is asked for the bounties channel's guild only when the player has
 * a bounty to show.
 */
@Injectable()
export class PlayerBountySectionService {
  private readonly logger = new Logger(PlayerBountySectionService.name);

  constructor(
    private readonly bountiesQueries: BountiesQueriesService,
    private readonly databaseTimeout: DatabaseTimeoutService,
    private readonly config: DiscordBotConfigService,
    private readonly channelMessages: ChannelMessageService,
    private readonly bountyLine: PlayerBountyLineService,
    private readonly errorLog: ErrorLogService,
  ) {}

  async build(playerId: number): Promise<string | undefined> {
    const bounties = await this.findBounties(playerId);
    if (bounties.length === 0) {
      return undefined;
    }
    return this.bountyLine.build({
      bounties,
      channel: await this.findChannel(),
    });
  }

  private async findBounties(playerId: number): Promise<DeepdiveBounty[]> {
    const summary = `Failed to look up the bounties of player ${playerId}`;
    try {
      const rows = await this.databaseTimeout.run(
        this.bountiesQueries.findDeepdiveSummary(playerId),
        null,
      );
      if (rows === null) {
        this.errorLog.logWarn(this.logger, summary, 'timed out');
        return [];
      }
      return rows;
    } catch (error) {
      this.errorLog.logError(this.logger, summary, error);
      return [];
    }
  }

  private async findChannel(): Promise<BountyChannel | undefined> {
    const channelId = this.config.getBountiesDiscordChannelId();
    if (channelId === undefined) {
      return undefined;
    }
    try {
      const channel = await this.databaseTimeout.run(
        this.channelMessages.findChannel(channelId),
        TIMED_OUT,
        GUILD_LOOKUP_TIMEOUT_MS,
      );
      if (channel === TIMED_OUT) {
        this.errorLog.logWarn(
          this.logger,
          `Failed to look up the guild of bounties channel ${channelId}`,
          'timed out',
        );
        return undefined;
      }
      const { guildId, holdsPosts } = channel;
      return guildId === undefined
        ? undefined
        : { guildId, channelId, holdsPosts };
    } catch (error) {
      this.errorLog.logError(
        this.logger,
        `Failed to look up the guild of bounties channel ${channelId}`,
        error,
      );
      return undefined;
    }
  }
}
