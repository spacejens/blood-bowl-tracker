import type { CommandReplyOptions } from '@blood-bowl-tracker/discord-client';
import { Injectable } from '@nestjs/common';
import type { APIEmbedField, InteractionReplyOptions } from 'discord.js';
import { MessageFlags } from 'discord.js';

import type { BountyAnnouncementOutcome } from '../../bounty-announcements/bounty-announcement.service';
import { BountyPayerService } from '../../bounty-announcements/bounty-payer.service';
import {
  BOUNTY_ANNOUNCEMENT_FAILED_NOTE,
  BOUNTY_BLANK_REASON_MESSAGE,
  BOUNTY_ERA_ENDED_MESSAGE,
  BOUNTY_NO_TEAM_ERA_MESSAGE,
  BOUNTY_NOT_ACTIVE_MESSAGE,
  BOUNTY_NOT_FOUND_MESSAGE,
  BOUNTY_NOTHING_TO_EDIT_MESSAGE,
  BOUNTY_PHOTO_DOWNLOAD_FAILED_MESSAGE,
  BOUNTY_PHOTO_NOT_IMAGE_MESSAGE,
  BOUNTY_PHOTO_REQUIRED_MESSAGE,
  BOUNTY_PLAYER_GONE_MESSAGE,
  BOUNTY_PLAYER_NOT_FOUND_MESSAGE,
  BOUNTY_SAME_TEAM_MESSAGE,
  BOUNTY_TEAM_NOT_FOUND_MESSAGE,
} from '../../error-messages';
import { NumberFormatterService } from '../../shared/number-formatter.service';

/** What a confirmation shows of one bounty. */
export interface BountySummary {
  playerName: string;
  /** Null when nobody knows who put the bounty up. */
  payingTeamName: string | null;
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
  | 'nothingToEdit'
  | 'photoRequired'
  | 'photoNotImage'
  | 'photoDownloadFailed';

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
  photoRequired: BOUNTY_PHOTO_REQUIRED_MESSAGE,
  photoNotImage: BOUNTY_PHOTO_NOT_IMAGE_MESSAGE,
  photoDownloadFailed: BOUNTY_PHOTO_DOWNLOAD_FAILED_MESSAGE,
};

/**
 * The replies of `/addbounty`, `/editbounty` and `/removebounty`: a
 * confirmation embed of what was recorded, or an error. Both replace the
 * command's deferred reply, so both are private to the admin, with the
 * dispatcher's Share publicly button. A field value
 * longer than Discord's 1024-character limit, such as the reason of an
 * imported bounty, is cut short with an ellipsis. When the bounties-channel
 * announcement could not be updated, the confirmation carries a footer
 * saying so.
 *
 * Pure formatting whose collaborators are themselves pure, so specs may pass
 * them real.
 */
@Injectable()
export class BountyReplyService {
  constructor(
    private readonly numbers: NumberFormatterService,
    private readonly payer: BountyPayerService,
  ) {}

  added(
    bounty: BountySummary,
    announcement: BountyAnnouncementOutcome,
  ): CommandReplyOptions {
    return this.confirmation(
      'Bounty added',
      [
        ...this.target(bounty),
        { name: 'Amount', value: this.numbers.gp(bounty.amount) },
        { name: 'Reason', value: bounty.reason },
      ],
      announcement,
    );
  }

  edited(change: {
    before: BountySummary;
    after: BountySummary;
    announcement: BountyAnnouncementOutcome;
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
    return this.confirmation(
      'Bounty edited',
      [...this.target(after), { name: 'Amount', value: amount }, ...reason],
      change.announcement,
    );
  }

  removed(
    bounty: BountySummary,
    announcement: BountyAnnouncementOutcome,
  ): CommandReplyOptions {
    return this.confirmation(
      'Bounty removed',
      [
        ...this.target(bounty),
        { name: 'Amount', value: this.numbers.gp(bounty.amount) },
        { name: 'Reason', value: bounty.reason },
      ],
      announcement,
    );
  }

  error(kind: BountyErrorKind): InteractionReplyOptions {
    return { content: ERROR_MESSAGES[kind], flags: MessageFlags.Ephemeral };
  }

  private target(bounty: BountySummary): APIEmbedField[] {
    return [
      { name: 'Player', value: bounty.playerName },
      { name: 'Paid by', value: this.payer.name(bounty.payingTeamName) },
    ];
  }

  private confirmation(
    title: string,
    fields: APIEmbedField[],
    announcement: BountyAnnouncementOutcome,
  ): CommandReplyOptions {
    return {
      embeds: [
        {
          title,
          fields: fields.map((field) => ({
            ...field,
            value: this.fit(field.value),
          })),
          ...(announcement === 'failed'
            ? { footer: { text: BOUNTY_ANNOUNCEMENT_FAILED_NOTE } }
            : {}),
        },
      ],
    };
  }

  private fit(value: string): string {
    return value.length <= MAX_FIELD_VALUE_LENGTH
      ? value
      : `${value.slice(0, MAX_FIELD_VALUE_LENGTH - 1)}…`;
  }
}
