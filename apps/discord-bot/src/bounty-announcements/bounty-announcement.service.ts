import { ChannelMessageService } from '@blood-bowl-tracker/discord-client';
import { BountiesService } from '@blood-bowl-tracker/game-data';
import {
  BountiesQueriesService,
  PlayersQueriesService,
} from '@blood-bowl-tracker/game-data-queries';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Injectable, Logger } from '@nestjs/common';

import { DiscordBotConfigService } from '../discord-bot-config.service';
import { BountyAnnouncementMessageService } from './bounty-announcement-message.service';

/**
 * How a refresh went: `updated` (the announcement matches the player's
 * bounties, which may mean there is none), `not-configured` (no bounties
 * channel, so nothing is announced) or `failed` (logged; the next refresh
 * of that player tries again).
 */
export type BountyAnnouncementOutcome = 'updated' | 'not-configured' | 'failed';

/**
 * Keeps a player's announcement in the bounties channel in line with their
 * active bounties. Every bounty admin command calls `refresh` once its change
 * is stored, with the id of the player the bounty is on.
 *
 * A refresh replaces the announcement: the old message is deleted and, if
 * active bounties remain, a new one listing all of them is posted and its id
 * stored on them. The deleted message's id is forgotten on every bounty of
 * the player still holding it, so the only id left is the live one.
 *
 * Refreshes of one player run one at a time, so concurrent commands cannot
 * leave two announcements. The bot has a single active instance, so this is
 * in-process. A refresh never rejects: any failure is logged and reported as
 * `failed`, because the bounty change itself has already been stored.
 */
@Injectable()
export class BountyAnnouncementService {
  private readonly logger = new Logger(BountyAnnouncementService.name);
  private readonly running = new Map<
    number,
    Promise<BountyAnnouncementOutcome>
  >();

  constructor(
    private readonly config: DiscordBotConfigService,
    private readonly bountiesQueries: BountiesQueriesService,
    private readonly bounties: BountiesService,
    private readonly players: PlayersQueriesService,
    private readonly channelMessages: ChannelMessageService,
    private readonly message: BountyAnnouncementMessageService,
    private readonly errorLog: ErrorLogService,
  ) {}

  refresh(playerId: number): Promise<BountyAnnouncementOutcome> {
    const channelId = this.config.getBountiesDiscordChannelId();
    if (channelId === undefined) {
      return Promise.resolve('not-configured');
    }
    const previous =
      this.running.get(playerId) ??
      Promise.resolve<BountyAnnouncementOutcome>('updated');
    const run = previous.then(() => this.replace({ channelId, playerId }));
    this.running.set(playerId, run);
    void run.finally(() => {
      if (this.running.get(playerId) === run) {
        this.running.delete(playerId);
      }
    });
    return run;
  }

  private async replace(target: {
    channelId: string;
    playerId: number;
  }): Promise<BountyAnnouncementOutcome> {
    const { channelId, playerId } = target;
    try {
      const [active, current] = await Promise.all([
        this.bountiesQueries.findActiveByPlayer(playerId),
        this.bountiesQueries.findAnnouncementMessageId(playerId),
      ]);
      if (current !== undefined) {
        await this.channelMessages.deleteMessage(channelId, current);
        await this.bounties.clearAnnouncementMessageId(playerId, current);
      }
      if (active.length > 0) {
        const player = await this.players.findById(playerId);
        if (player === undefined) {
          throw new Error(`No player has id ${playerId}`);
        }
        const messageId = await this.channelMessages.postMessage(
          channelId,
          this.message.build({ player, bounties: active }),
        );
        await this.bounties.setAnnouncementMessageId(playerId, messageId);
      }
      return 'updated';
    } catch (error) {
      this.errorLog.logError(
        this.logger,
        `Failed to refresh the bounty announcement of player ${playerId}`,
        error,
      );
      return 'failed';
    }
  }
}
