import { ChannelMessageService } from '@blood-bowl-tracker/discord-client';
import { BountiesService } from '@blood-bowl-tracker/game-data';
import type { PlayerDetail } from '@blood-bowl-tracker/game-data-queries';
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

/** The announcement messages a refresh found and posted, as far as it got. */
interface AnnouncementMessageIds {
  previous?: string;
  posted?: string;
}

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
 * in-process. A refresh never rejects: any failure is logged, with the
 * channel, player and message ids involved, and reported as `failed`,
 * because the bounty change itself has already been stored.
 *
 * The player is looked up before anything changes, so a player that cannot
 * be found leaves the announcement as it was. A new announcement whose id
 * cannot be stored is deleted again, best-effort, since a message with no
 * stored id would never be replaced or taken down.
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
    const messages: AnnouncementMessageIds = {};
    try {
      const [active, current] = await Promise.all([
        this.bountiesQueries.findActiveByPlayer(playerId),
        this.bountiesQueries.findAnnouncementMessageId(playerId),
      ]);
      messages.previous = current;
      // Looked up before anything changes, so a missing player leaves the
      // current announcement in place.
      const player =
        active.length > 0 ? await this.findPlayer(playerId) : undefined;
      if (current !== undefined) {
        await this.channelMessages.deleteMessage(channelId, current);
        await this.bounties.clearAnnouncementMessageId(playerId, current);
      }
      if (player !== undefined) {
        messages.posted = await this.channelMessages.postMessage(
          channelId,
          this.message.build({ player, bounties: active }),
        );
        await this.store({ channelId, playerId, messageId: messages.posted });
      }
      return 'updated';
    } catch (error) {
      this.errorLog.logError(
        this.logger,
        `Failed to refresh the bounty announcement of player ${playerId} in channel ${channelId}${this.describe(messages)}`,
        error,
      );
      return 'failed';
    }
  }

  private async findPlayer(playerId: number): Promise<PlayerDetail> {
    const player = await this.players.findById(playerId);
    if (player === undefined) {
      throw new Error(`No player has id ${playerId}`);
    }
    return player;
  }

  /**
   * Stores the id of a just-posted announcement. Should that fail, the
   * message is deleted again, best-effort, so the next refresh does not
   * leave it behind next to a new one; the store's failure is rethrown
   * either way.
   */
  private async store(posted: {
    channelId: string;
    playerId: number;
    messageId: string;
  }): Promise<void> {
    const { channelId, playerId, messageId } = posted;
    try {
      await this.bounties.setAnnouncementMessageId(playerId, messageId);
    } catch (error) {
      await this.channelMessages
        .deleteMessage(channelId, messageId)
        .catch((cleanupError: unknown) =>
          this.errorLog.logError(
            this.logger,
            `Failed to delete bounty announcement message ${messageId} in channel ${channelId} of player ${playerId}, whose id could not be stored; it stays posted until deleted by hand`,
            cleanupError,
          ),
        );
      throw error;
    }
  }

  /** The message ids a refresh got to, for its failure log. */
  private describe(messages: AnnouncementMessageIds): string {
    const parts = [
      ...(messages.previous === undefined
        ? []
        : [`previous message ${messages.previous}`]),
      ...(messages.posted === undefined
        ? []
        : [`posted message ${messages.posted}`]),
    ];
    return parts.length === 0 ? '' : ` (${parts.join(', ')})`;
  }
}
