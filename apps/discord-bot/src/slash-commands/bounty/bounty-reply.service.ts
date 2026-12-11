import type { CommandReplyOptions } from '@blood-bowl-tracker/discord-client';
import { Injectable } from '@nestjs/common';
import type { APIEmbedField, InteractionReplyOptions } from 'discord.js';
import { MessageFlags } from 'discord.js';

import {
  BOUNTY_BLANK_REASON_MESSAGE,
  BOUNTY_ERA_ENDED_MESSAGE,
  BOUNTY_NO_TEAM_ERA_MESSAGE,
  BOUNTY_NOT_ACTIVE_MESSAGE,
  BOUNTY_NOT_FOUND_MESSAGE,
  BOUNTY_NOTHING_TO_EDIT_MESSAGE,
  BOUNTY_PLAYER_GONE_MESSAGE,
  BOUNTY_PLAYER_NOT_FOUND_MESSAGE,
  BOUNTY_SAME_TEAM_MESSAGE,
  BOUNTY_TEAM_NOT_FOUND_MESSAGE,
} from '../../error-messages';
import { NumberFormatterService } from '../../shared/number-formatter.service';

/** What a confirmation shows of one bounty. */
export interface BountySummary {
  playerName: string;
  payingTeamName: string;
  amount: number;
  reason: string;
}

/** Why a bounty admin command refused, each with its own private message. */
export type BountyErrorKind =
  | 'playerNotFound'
  | 'playerGone'
  | 'teamNotFound'
  | 'sameTeam'
  | 'noTeamEra'
  | 'eraEnded'
  | 'blankReason'
  | 'bountyNotFound'
  | 'bountyNotActive'
  | 'nothingToEdit';

/** Discord's limit on one embed field's value. */
const MAX_FIELD_VALUE_LENGTH = 1024;

const ERROR_MESSAGES: Record<BountyErrorKind, string> = {
  playerNotFound: BOUNTY_PLAYER_NOT_FOUND_MESSAGE,
  playerGone: BOUNTY_PLAYER_GONE_MESSAGE,
  teamNotFound: BOUNTY_TEAM_NOT_FOUND_MESSAGE,
  sameTeam: BOUNTY_SAME_TEAM_MESSAGE,
  noTeamEra: BOUNTY_NO_TEAM_ERA_MESSAGE,
  eraEnded: BOUNTY_ERA_ENDED_MESSAGE,
  blankReason: BOUNTY_BLANK_REASON_MESSAGE,
  bountyNotFound: BOUNTY_NOT_FOUND_MESSAGE,
  bountyNotActive: BOUNTY_NOT_ACTIVE_MESSAGE,
  nothingToEdit: BOUNTY_NOTHING_TO_EDIT_MESSAGE,
};

/**
 * The replies of `/addbounty`, `/editbounty` and `/removebounty`: a public
 * confirmation embed of what was recorded, or a private error. A field value
 * longer than Discord's 1024-character limit, such as the reason of an
 * imported bounty, is cut short with an ellipsis.
 *
 * Pure formatting whose one collaborator is itself pure, so specs may pass
 * it real.
 */
@Injectable()
export class BountyReplyService {
  constructor(private readonly numbers: NumberFormatterService) {}

  added(bounty: BountySummary): CommandReplyOptions {
    return this.confirmation('Bounty added', [
      ...this.target(bounty),
      { name: 'Amount', value: this.numbers.gp(bounty.amount) },
      { name: 'Reason', value: bounty.reason },
    ]);
  }

  edited(change: {
    before: BountySummary;
    after: BountySummary;
  }): CommandReplyOptions {
    const { before, after } = change;
    const amount =
      before.amount === after.amount
        ? this.numbers.gp(after.amount)
        : `${this.numbers.gp(before.amount)} → ${this.numbers.gp(after.amount)}`;
    const reason: APIEmbedField[] =
      before.reason === after.reason
        ? [{ name: 'Reason', value: after.reason }]
        : [
            { name: 'Old reason', value: before.reason },
            { name: 'New reason', value: after.reason },
          ];
    return this.confirmation('Bounty edited', [
      ...this.target(after),
      { name: 'Amount', value: amount },
      ...reason,
    ]);
  }

  removed(bounty: BountySummary): CommandReplyOptions {
    return this.confirmation('Bounty removed', [
      ...this.target(bounty),
      { name: 'Amount', value: this.numbers.gp(bounty.amount) },
      { name: 'Reason', value: bounty.reason },
    ]);
  }

  error(kind: BountyErrorKind): InteractionReplyOptions {
    return { content: ERROR_MESSAGES[kind], flags: MessageFlags.Ephemeral };
  }

  private target(bounty: BountySummary): APIEmbedField[] {
    return [
      { name: 'Player', value: bounty.playerName },
      { name: 'Paid by', value: bounty.payingTeamName },
    ];
  }

  private confirmation(
    title: string,
    fields: APIEmbedField[],
  ): CommandReplyOptions {
    return {
      embeds: [
        {
          title,
          fields: fields.map((field) => ({
            ...field,
            value: this.fit(field.value),
          })),
        },
      ],
      publicReply: true,
    };
  }

  private fit(value: string): string {
    return value.length <= MAX_FIELD_VALUE_LENGTH
      ? value
      : `${value.slice(0, MAX_FIELD_VALUE_LENGTH - 1)}…`;
  }
}
