import { ChannelMessageService } from '@blood-bowl-tracker/discord-client';
import type { SettledBountyOutcome } from '@blood-bowl-tracker/domain-enums';
import { SETTLED_BOUNTY_OUTCOMES } from '@blood-bowl-tracker/domain-enums';
import { BountiesService } from '@blood-bowl-tracker/game-data';
import type {
  BountyClaimant,
  PlayerDetail,
  SettledPlayerBounty,
} from '@blood-bowl-tracker/game-data-queries';
import {
  BountiesQueriesService,
  PlayersQueriesService,
} from '@blood-bowl-tracker/game-data-queries';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Injectable, Logger } from '@nestjs/common';
import type { RESTPostAPIChannelMessageJSONBody } from 'discord.js';

import { BountyAnnouncementService } from '../bounty-announcements/bounty-announcement.service';
import { DiscordBotConfigService } from '../discord-bot-config.service';
import { BountySettlementMessageService } from './bounty-settlement-message.service';

/** A settlement of one player's bounties, as the game event announces it. */
export interface SettledPlayer {
  playerId: number;
  /** When the bounties were settled: every bounty settled together has it. */
  settledAt: Date;
  /** A settlement that is stored but never announced, such as an import's. */
  silent: boolean;
}

/** One announcement in progress, with what its failure log names. */
interface AnnouncementRun {
  settled: SettledPlayer;
  channelId: string | undefined;
  /**
   * The settlement messages this run posted and set out to replace, in the
   * order it did so, such as `posted message 222`.
   */
  steps: string[];
}

/** Where a settlement message goes and whose bounties it shows. */
interface AnnouncementTarget {
  run: AnnouncementRun;
  channelId: string;
  player: PlayerDetail;
}

/**
 * Announces in the bounties channel how a player's bounties were settled,
 * once the settlement is stored.
 *
 * The player's wanted announcement is taken down first, since none of their
 * bounties is active any more. Bounties settled together that no message
 * announces yet are posted in one new settlement message, whose id is
 * stored on exactly those bounties. Bounties a message already announces
 * were corrected (a killed player's claimant found, say): each such message
 * is replaced, so the channel is notified of the correction. A new message
 * is built from every bounty the old one announces and posted, its id is
 * stored on exactly those bounties, and only then is the old message
 * deleted, best-effort: a failure to delete it is logged and does not fail
 * the announcement. Posting first and deleting last means a failure never
 * loses the message. A message deleted by hand is replaced like any other.
 *
 * The bounties are found by the instant they were settled, so a run that
 * failed part way finds the same ones when retried and finishes the job:
 * bounties already posted hold their message's id, so they are replaced
 * rather than posted next to it. A retry can therefore replace a message a
 * second time. That is why any Discord or storage failure is logged, with
 * the channel, player and message ids involved, and rethrown: the caller
 * retries. A posted message whose id cannot be stored is deleted again,
 * best-effort, so the retry does not leave it behind next to the new one.
 */
@Injectable()
export class BountySettlementAnnouncerService {
  private readonly logger = new Logger(BountySettlementAnnouncerService.name);

  constructor(
    private readonly config: DiscordBotConfigService,
    private readonly bountiesQueries: BountiesQueriesService,
    private readonly bounties: BountiesService,
    private readonly players: PlayersQueriesService,
    private readonly announcements: BountyAnnouncementService,
    private readonly channelMessages: ChannelMessageService,
    private readonly message: BountySettlementMessageService,
    private readonly errorLog: ErrorLogService,
  ) {}

  async announce(settled: SettledPlayer): Promise<void> {
    const run: AnnouncementRun = {
      settled,
      channelId: this.config.getBountiesDiscordChannelId(),
      steps: [],
    };
    try {
      await this.perform(run);
    } catch (error) {
      this.errorLog.logError(
        this.logger,
        `Failed to announce the bounty settlement of player ${settled.playerId}${this.describe(run)}`,
        error,
      );
      throw error;
    }
  }

  private async perform(run: AnnouncementRun): Promise<void> {
    const { playerId, settledAt, silent } = run.settled;
    const pending = await this.bountiesQueries.findSettledAt({
      playerId,
      settledAt,
    });
    if (pending.length === 0) {
      return;
    }
    await this.takeDownWanted(playerId);
    if (silent || run.channelId === undefined) {
      return;
    }
    const player = await this.findPlayer(playerId);
    if (player === undefined) {
      return;
    }
    const target = { run, channelId: run.channelId, player };
    await this.postFresh(target, pending);
    await this.replacePosted(target, pending);
  }

  private async takeDownWanted(playerId: number): Promise<void> {
    if ((await this.announcements.refresh(playerId)) === 'failed') {
      throw new Error(
        `Failed to take down the wanted announcement of player ${playerId}`,
      );
    }
  }

  private async findPlayer(
    playerId: number,
  ): Promise<PlayerDetail | undefined> {
    const player = await this.players.findById(playerId);
    if (player === undefined) {
      this.logger.warn(
        `No player has id ${playerId}, so the settlement of their bounties is not announced`,
      );
    }
    return player;
  }

  /** Posts the bounties no message announces yet, and stores the message's id on them. */
  private async postFresh(
    target: AnnouncementTarget,
    pending: readonly SettledPlayerBounty[],
  ): Promise<void> {
    const fresh = pending.filter(
      (bounty) => bounty.settlementMessageId === null,
    );
    if (fresh.length > 0) {
      await this.postAndStore(target, fresh);
    }
  }

  /**
   * Posts a settlement message for `bounties` and stores its id on exactly
   * those bounties, resolving to the id. Should the store fail, the message
   * is deleted again, best-effort, and the store's failure is rethrown
   * either way.
   */
  private async postAndStore(
    target: AnnouncementTarget,
    bounties: readonly SettledPlayerBounty[],
  ): Promise<string> {
    const { run, channelId } = target;
    const body = await this.build(target.player, bounties);
    const messageId = await this.channelMessages.postMessage(channelId, body);
    run.steps.push(`posted message ${messageId}`);
    try {
      await this.bounties.setSettlementMessageId(
        bounties.map((bounty) => bounty.id),
        messageId,
      );
    } catch (error) {
      await this.channelMessages
        .deleteMessage(channelId, messageId)
        .catch((cleanupError: unknown) =>
          this.errorLog.logError(
            this.logger,
            `Failed to delete bounty settlement message ${messageId} in channel ${channelId} of player ${run.settled.playerId}, whose id could not be stored; it stays posted until deleted by hand`,
            cleanupError,
          ),
        );
      throw error;
    }
    return messageId;
  }

  /** Replaces every message that already announces one of the settled bounties. */
  private async replacePosted(
    target: AnnouncementTarget,
    pending: readonly SettledPlayerBounty[],
  ): Promise<void> {
    const messageIds = new Set(
      pending
        .map((bounty) => bounty.settlementMessageId)
        .filter((id): id is string => id !== null),
    );
    for (const messageId of messageIds) {
      await this.replace(target, messageId);
    }
  }

  /**
   * Replaces one message with a new one built from every bounty it
   * announces. The old message is deleted only once the new one's id is
   * stored, and a failure to delete it is logged rather than rethrown: a
   * retry would replace the message yet again.
   */
  private async replace(
    target: AnnouncementTarget,
    oldMessageId: string,
  ): Promise<void> {
    const { run, channelId } = target;
    const group =
      await this.bountiesQueries.findBySettlementMessageId(oldMessageId);
    if (group.length === 0) {
      return;
    }
    run.steps.push(`replacing message ${oldMessageId}`);
    const newMessageId = await this.postAndStore(target, group);
    await this.channelMessages
      .deleteMessage(channelId, oldMessageId)
      .catch((deleteError: unknown) =>
        this.errorLog.logError(
          this.logger,
          `Failed to delete bounty settlement message ${oldMessageId} in channel ${channelId} of player ${run.settled.playerId}, replaced by message ${newMessageId}; it stays posted until deleted by hand`,
          deleteError,
        ),
      );
  }

  /** The message for bounties settled together, whose first one tells how. */
  private async build(
    player: PlayerDetail,
    bounties: readonly SettledPlayerBounty[],
  ): Promise<RESTPostAPIChannelMessageJSONBody> {
    const outcome = this.settledOutcome(bounties[0]);
    const claimant =
      outcome === 'claimed' ? await this.findClaimant(bounties[0]) : undefined;
    return this.message.build({
      player: {
        id: player.id,
        name: player.name,
        positionName: player.positionName,
        teamName: player.teamName,
      },
      outcome,
      bounties,
      claimant,
    });
  }

  private settledOutcome(bounty: SettledPlayerBounty): SettledBountyOutcome {
    const outcome = SETTLED_BOUNTY_OUTCOMES.find(
      (settled) => settled === bounty.outcome,
    );
    if (outcome === undefined) {
      throw new Error(
        `Bounty ${bounty.id} is not settled (outcome ${bounty.outcome})`,
      );
    }
    return outcome;
  }

  private findClaimant(
    bounty: SettledPlayerBounty,
  ): Promise<BountyClaimant | undefined> {
    if (bounty.claimingTeamEraId === null) {
      return Promise.resolve(undefined);
    }
    return this.bountiesQueries.findClaimant({
      teamEraId: bounty.claimingTeamEraId,
      playerId: bounty.claimingPlayerId,
    });
  }

  /** Where a run got to, for its failure log. */
  private describe(run: AnnouncementRun): string {
    const channel =
      run.channelId === undefined ? '' : ` in channel ${run.channelId}`;
    return run.steps.length === 0
      ? channel
      : `${channel} (${run.steps.join(', ')})`;
  }
}
