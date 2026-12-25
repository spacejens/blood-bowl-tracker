import type {
  BountyOutcome,
  SettledBountyOutcome,
} from '@blood-bowl-tracker/domain-enums';
import { SETTLED_BOUNTY_OUTCOMES } from '@blood-bowl-tracker/domain-enums';
import type { DeepdiveBounty } from '@blood-bowl-tracker/game-data-queries';
import { Injectable } from '@nestjs/common';
import { channelLink, messageLink } from 'discord.js';

import { NumberFormatterService } from '../../shared/number-formatter.service';

/** The bounties channel, as a message link into it needs it. */
export interface BountyChannel {
  guildId: string;
  channelId: string;
  /**
   * Whether the channel is a forum or media channel, where a message's id is
   * its post's thread id and the link goes to the post, not into the channel.
   */
  holdsPosts: boolean;
}

export interface PlayerBountyLineInput {
  bounties: DeepdiveBounty[];
  /** `undefined` when no link can be built: no channel, or no known guild. */
  channel: BountyChannel | undefined;
}

/** How the line names each settled outcome; both escapes read the same. */
const SETTLED_LABELS: Record<SettledBountyOutcome, string> = {
  claimed: 'claimed',
  killed: 'killed',
  escaped_retired: 'escaped',
  escaped_era_ended: 'escaped',
};

type SettledDeepdiveBounty = DeepdiveBounty & {
  outcome: SettledBountyOutcome;
  settledAt: Date;
};

/**
 * The player deepdive's bounty line. Active bounties win: their total,
 * linked to the player's announcement when there is one to link to.
 * Otherwise the player's most recent settlement (the settled bounties
 * sharing the latest settlement time), linked to its settlement message when
 * there is one to link to. A removed bounty never counts. `undefined` means
 * no line.
 */
@Injectable()
export class PlayerBountyLineService {
  constructor(private readonly numbers: NumberFormatterService) {}

  build({ bounties, channel }: PlayerBountyLineInput): string | undefined {
    const active = bounties.filter((bounty) => bounty.outcome === 'active');
    if (active.length > 0) {
      const link = this.link(
        channel,
        // The newest stored announcement is the live one.
        active.findLast((bounty) => bounty.announcementMessageId !== null)
          ?.announcementMessageId,
      );
      return `Bounty: ${this.linked(this.total(active), link)}`;
    }
    const latest = this.latestSettlement(bounties);
    if (latest.length === 0) {
      return undefined;
    }
    const link = this.link(
      channel,
      latest.find((bounty) => bounty.settlementMessageId !== null)
        ?.settlementMessageId,
    );
    const labels = new Set(
      latest.map((bounty) => SETTLED_LABELS[bounty.outcome]),
    );
    // Bounties settled at the same instant can still have settled differently,
    // and then no single label would be true of the whole total.
    const label = labels.size === 1 ? [...labels].at(0) : undefined;
    return `Bounty settled: ${this.linked(this.total(latest), link)}${label === undefined ? '' : ` (${label})`}`;
  }

  /** The amount as a Markdown link when there is one, else as plain text. */
  private linked(amount: string, link: string | undefined): string {
    return link === undefined ? amount : `[${amount}](${link})`;
  }

  private total(bounties: DeepdiveBounty[]): string {
    return this.numbers.gp(
      bounties.reduce((sum, bounty) => sum + bounty.amount, 0),
    );
  }

  private link(
    channel: BountyChannel | undefined,
    messageId: string | null | undefined,
  ): string | undefined {
    if (
      channel === undefined ||
      messageId === null ||
      messageId === undefined
    ) {
      return undefined;
    }
    const { guildId, channelId, holdsPosts } = channel;
    return holdsPosts
      ? channelLink(messageId, guildId)
      : messageLink(channelId, messageId, guildId);
  }

  /** The settled bounties sharing the latest settlement time. */
  private latestSettlement(
    bounties: DeepdiveBounty[],
  ): SettledDeepdiveBounty[] {
    const settled = bounties.filter(
      (bounty): bounty is SettledDeepdiveBounty =>
        bounty.settledAt !== null &&
        (SETTLED_BOUNTY_OUTCOMES as readonly BountyOutcome[]).includes(
          bounty.outcome,
        ),
    );
    const latest = Math.max(
      ...settled.map((bounty) => bounty.settledAt.getTime()),
    );
    return settled.filter((bounty) => bounty.settledAt.getTime() === latest);
  }
}
