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
 * Gathers what the player deepdive's bounty line needs and builds it.
 *
 * The line is supplementary, like the unspent SPP line, so this never
 * rejects: a timed-out or failed bounty lookup is logged and leaves the line
 * out, and a failed guild lookup is logged and leaves the line unlinked.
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
      const guildId = await this.channelMessages.findGuildId(channelId);
      return guildId === undefined ? undefined : { guildId, channelId };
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
