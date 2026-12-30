import { ChannelMessageService } from '@blood-bowl-tracker/discord-client';
import type {
  CreateNominationResult,
  NewNominationInput,
  NominationRemover,
  RemoveNominationRefusal,
} from '@blood-bowl-tracker/game-data';
import { NominationRecordsService } from '@blood-bowl-tracker/game-data';
import type {
  NominationDetail,
  PlayerDetail,
  PlayerKillerInfo,
} from '@blood-bowl-tracker/game-data-queries';
import {
  NominationsQueriesService,
  PlayerContextNamesService,
  PlayerDeathService,
  PlayersQueriesService,
} from '@blood-bowl-tracker/game-data-queries';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Injectable, Logger } from '@nestjs/common';

import { DatabaseTimeoutService } from '../database-timeout.service';
import { DiscordBotConfigService } from '../discord-bot-config.service';
import { PlayerTpLinkEligibilityService } from '../tp-links/player-tp-link-eligibility.service';
import type { TpRosterAndMatchUrls } from '../tp-links/tp-link-line.service';
import { TpLinksService } from '../tp-links/tp-links.service';
import { NominationMessageService } from './nomination-message.service';
import { NominationTextService } from './nomination-text.service';

/**
 * How the nominations channel followed a stored change: `updated` (it is in
 * line with what is stored, which may have needed nothing), `not-configured`
 * (no nominations channel, so nothing is posted) or `failed` (logged, and
 * not retried).
 */
export type NominationChannelOutcome = 'updated' | 'not-configured' | 'failed';

/** What came of a nomination. */
export type NominateResult =
  | {
      outcome: 'created';
      nominationId: number;
      channel: NominationChannelOutcome;
    }
  | Exclude<CreateNominationResult, { outcome: 'created' }>;

/** What came of removing a nomination. */
export type WithdrawResult =
  | { outcome: 'removed'; channel: NominationChannelOutcome }
  | { outcome: RemoveNominationRefusal };

/** A nomination's post that was just sent. */
interface PostedMessage {
  channelId: string;
  nominationId: number;
  messageId: string;
}

/**
 * Makes and removes nominations and keeps the nominations channel in line:
 * each nomination has a post, deleted when the nomination is removed. Every
 * nomination goes through here, the bot's own included, for which the caller
 * passes the bot's user id and `byBot`, except the bot's nominations of season
 * leaders: those are stored as a set and then only posted here.
 *
 * The change is stored first. A post or deletion that then fails does not
 * undo it: it is logged and reported as `failed`. A post whose id could not
 * be stored, or whose nomination was removed while it was being sent, is
 * deleted again, since nothing would do so later.
 */
@Injectable()
export class NominationPostsService {
  private readonly logger = new Logger(NominationPostsService.name);

  constructor(
    private readonly config: DiscordBotConfigService,
    private readonly records: NominationRecordsService,
    private readonly nominations: NominationsQueriesService,
    private readonly playerContext: PlayerContextNamesService,
    private readonly channelMessages: ChannelMessageService,
    private readonly message: NominationMessageService,
    private readonly text: NominationTextService,
    private readonly errorLog: ErrorLogService,
    private readonly players: PlayersQueriesService,
    private readonly playerDeath: PlayerDeathService,
    private readonly databaseTimeout: DatabaseTimeoutService,
    private readonly tpLinks: TpLinksService,
    private readonly tpEligibility: PlayerTpLinkEligibilityService,
  ) {}

  /** The caller has checked that the player and match may be nominated. */
  async nominate(input: NewNominationInput): Promise<NominateResult> {
    const created = await this.records.create(input);
    return created.outcome === 'created'
      ? { ...created, channel: await this.post(created.nominationId) }
      : created;
  }

  async withdraw(
    nominationId: number,
    by: NominationRemover,
  ): Promise<WithdrawResult> {
    const removed = await this.records.remove(nominationId, by);
    return removed.outcome === 'removed'
      ? {
          outcome: 'removed',
          channel: await this.takeDown(nominationId, removed.channelMessageId),
        }
      : removed;
  }

  /**
   * Posts a stored nomination that has no post yet. Never rejects for a
   * failing post; see {@link NominationChannelOutcome}.
   */
  async post(nominationId: number): Promise<NominationChannelOutcome> {
    const channelId = this.config.getNominationsDiscordChannelId();
    if (channelId === undefined) {
      return 'not-configured';
    }
    try {
      const nomination = await this.nominations.findById(nominationId);
      if (nomination === undefined) {
        // Removed again already, so there is nothing to show.
        return 'updated';
      }
      const context = (
        await this.playerContext.getPlayerContextNamesByIds([
          nomination.playerId,
        ])
      ).get(nomination.playerId);
      const messageId = await this.channelMessages.postMessage(
        channelId,
        this.message.build(nomination, context, await this.tpUrls(nomination)),
        {
          title: this.text.postTitle(
            nomination.playerName,
            nomination.competitionName,
          ),
        },
      );
      return await this.store({ channelId, nominationId, messageId });
    } catch (error) {
      this.errorLog.logError(
        this.logger,
        `Failed to post nomination ${nominationId} in channel ${channelId}`,
        error,
      );
      return 'failed';
    }
  }

  /** Where the post links to in TP. Never rejects: no answer is no link. */
  private async tpUrls(
    nomination: NominationDetail,
  ): Promise<TpRosterAndMatchUrls> {
    const [rosterUrls, matchUrl] = await Promise.all([
      this.rosterUrls(nomination.playerId),
      nomination.matchId === null
        ? undefined
        : this.tpLinks.matchLink(nomination.matchId, nomination.competitionId),
    ]);
    return { rosterUrls, matchUrl };
  }

  /** The player's team roster pages; none when TP does not list the player. */
  private async rosterUrls(playerId: number): Promise<readonly string[]> {
    const teamEraId = await this.teamEraOnTp(playerId);
    return teamEraId === undefined
      ? []
      : ((await this.tpLinks.teamEraLinks([teamEraId])).get(teamEraId) ?? []);
  }

  /**
   * The player's team era while the player is on its TP team page. A failed
   * or timed out lookup is logged and gives undefined.
   */
  private async teamEraOnTp(playerId: number): Promise<number | undefined> {
    try {
      const player = await this.read<PlayerDetail | undefined>(
        this.players.findById(playerId),
      );
      if (player === undefined) {
        return undefined;
      }
      const killer = await this.read<PlayerKillerInfo | undefined>(
        this.playerDeath.getKillerInfo(playerId),
      );
      return this.tpEligibility.isOnTpTeamPage({
        status: player.status,
        deathRecorded: killer !== undefined,
      })
        ? player.teamEraId
        : undefined;
    } catch (error) {
      this.errorLog.logError(
        this.logger,
        `Failed to look up whether player ${playerId} is on a TP roster`,
        error,
      );
      return undefined;
    }
  }

  /** `work`'s result; throws when it takes too long. */
  private async read<T>(work: Promise<T>): Promise<T> {
    const result = await this.databaseTimeout.run<T | null>(work, null);
    if (result === null) {
      throw new Error('Timed out reading the database');
    }
    return result;
  }

  /**
   * Stores a new post's id, or deletes the post when that is not possible.
   * Returns `failed` when a post that should be gone stays.
   */
  private async store(
    posted: PostedMessage,
  ): Promise<NominationChannelOutcome> {
    let stored: boolean;
    try {
      stored = await this.records.setChannelMessageId(
        posted.nominationId,
        posted.messageId,
      );
    } catch (error) {
      await this.deleteUnrecorded(posted, 'whose id could not be stored');
      throw error;
    }
    return stored ||
      (await this.deleteUnrecorded(posted, 'which was removed while posting'))
      ? 'updated'
      : 'failed';
  }

  /** Deletes a post nothing will delete later; false, logged, if it stays. */
  private async deleteUnrecorded(
    { channelId, nominationId, messageId }: PostedMessage,
    why: string,
  ): Promise<boolean> {
    try {
      await this.channelMessages.deleteMessage(channelId, messageId);
      return true;
    } catch (error) {
      this.errorLog.logError(
        this.logger,
        `Failed to delete message ${messageId} in channel ${channelId} of nomination ${nominationId}, ${why}; it stays posted until deleted by hand`,
        error,
      );
      return false;
    }
  }

  private async takeDown(
    nominationId: number,
    messageId: string | null,
  ): Promise<NominationChannelOutcome> {
    const channelId = this.config.getNominationsDiscordChannelId();
    if (messageId === null) {
      return channelId === undefined ? 'not-configured' : 'updated';
    }
    if (channelId === undefined) {
      this.logger.warn(
        `Message ${messageId} of removed nomination ${nominationId} stays posted: no nominations channel is configured`,
      );
      return 'failed';
    }
    try {
      await this.channelMessages.deleteMessage(channelId, messageId);
      return 'updated';
    } catch (error) {
      this.errorLog.logError(
        this.logger,
        `Failed to delete message ${messageId} of removed nomination ${nominationId} in channel ${channelId}`,
        error,
      );
      return 'failed';
    }
  }
}
