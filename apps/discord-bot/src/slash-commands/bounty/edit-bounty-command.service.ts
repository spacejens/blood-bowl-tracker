import type { Bounty } from '@blood-bowl-tracker/db';
import type {
  CommandReply,
  MessagePhoto,
  SlashCommandDefinition,
} from '@blood-bowl-tracker/discord-client';
import type { BountyDetailChanges } from '@blood-bowl-tracker/game-data';
import { BountiesService } from '@blood-bowl-tracker/game-data';
import type { LabelledBounty } from '@blood-bowl-tracker/game-data-queries';
import { Injectable, OnModuleInit } from '@nestjs/common';
import type { ChatInputCommandInteraction } from 'discord.js';
import { ApplicationCommandOptionType } from 'discord.js';

import { BountyAnnouncementService } from '../../bounty-announcements/bounty-announcement.service';
import { BOUNTY_EDIT_DEFERRED_MESSAGE } from '../../error-messages';
import { SlashCommandRegistryService } from '../slash-command-registry.service';
import { ActiveBountyLookupService } from './active-bounty-lookup.service';
import { BountyAutocompleteService } from './bounty-autocomplete.service';
import { MAX_BOUNTY_AMOUNT, MAX_BOUNTY_REASON_LENGTH } from './bounty-limits';
import { BountyPhotoService } from './bounty-photo.service';
import type { BountyErrorKind } from './bounty-reply.service';
import { BountyReplyService } from './bounty-reply.service';

/**
 * The `/editbounty` admin command: changes an active bounty's amount,
 * reason and/or the player's photo, leaving everything else alone.
 * Restricted to the deployment's `admin` role, and deferred like
 * `/addbounty`, since updating the bounties-channel announcement can outlast
 * Discord's 3-second acknowledgement window: the `deferredMessage` shows at
 * once, and the confirmation showing old and new, or an error with nothing
 * changed, replaces it. The confirmation notes when the bounties-channel
 * announcement could not be updated.
 *
 * A new photo replaces the one on the player's wanted announcement; it is
 * checked and downloaded before anything changes. A photo alone changes no
 * bounty detail and only replaces the announcement, once it has checked
 * again, after the download, that the bounty is still active.
 */
@Injectable()
export class EditBountyCommandService implements OnModuleInit {
  constructor(
    private readonly registry: SlashCommandRegistryService,
    private readonly lookup: ActiveBountyLookupService,
    private readonly bounties: BountiesService,
    private readonly announcements: BountyAnnouncementService,
    private readonly reply: BountyReplyService,
    private readonly autocomplete: BountyAutocompleteService,
    private readonly photos: BountyPhotoService,
  ) {}

  onModuleInit(): void {
    this.registry.register(this.buildCommand());
  }

  buildCommand(): SlashCommandDefinition {
    return {
      name: 'editbounty',
      description: "Admin: Change an active bounty's amount, reason or photo",
      restrictedRole: 'admin',
      deferEphemeral: true,
      deferredMessage: BOUNTY_EDIT_DEFERRED_MESSAGE,
      options: [
        {
          name: 'bounty',
          description: 'The active bounty to change',
          type: ApplicationCommandOptionType.String,
          required: true,
          autocomplete: true,
        },
        {
          name: 'amount',
          description: 'The new amount in gold coins (optional)',
          type: ApplicationCommandOptionType.Integer,
          minValue: 1,
          maxValue: MAX_BOUNTY_AMOUNT,
        },
        {
          name: 'reason',
          description: 'The new reason (optional)',
          type: ApplicationCommandOptionType.String,
          maxLength: MAX_BOUNTY_REASON_LENGTH,
        },
        {
          name: 'photo',
          description:
            'A new photo of the player for the wanted post (optional)',
          type: ApplicationCommandOptionType.Attachment,
        },
      ],
      execute: (interaction) => this.execute(interaction),
      autocomplete: (interaction) => this.autocomplete.resolve(interaction),
    };
  }

  async execute(
    interaction: ChatInputCommandInteraction,
  ): Promise<CommandReply> {
    const amount = interaction.options.getInteger('amount');
    const reason = interaction.options.getString('reason')?.trim();
    const attachment = interaction.options.getAttachment('photo');
    if (amount === null && reason === undefined && attachment === null) {
      return this.reply.error('nothingToEdit');
    }
    if (reason === '') {
      return this.reply.error('blankReason');
    }
    const bountyOption = interaction.options.getString('bounty', true);
    const found = await this.lookup.find(bountyOption);
    if ('error' in found) {
      return this.reply.error(found.error);
    }
    const photoResult: { photo?: MessagePhoto } | { error: BountyErrorKind } =
      attachment === null ? {} : await this.photos.download(attachment);
    if ('error' in photoResult) {
      return this.reply.error(photoResult.error);
    }
    const updated:
      { amount: number; reason: string } | { error: BountyErrorKind } =
      amount === null && reason === undefined
        ? await this.recheckActive(bountyOption, found.bounty)
        : await this.updateDetails(found.bounty.id, {
            ...(amount === null ? {} : { amount }),
            ...(reason === undefined ? {} : { reason }),
          } as BountyDetailChanges);
    if ('error' in updated) {
      return this.reply.error(updated.error);
    }
    const announcement = await this.announcements.refresh(
      found.bounty.playerId,
      { photo: photoResult.photo },
    );
    return this.reply.edited({
      before: found.bounty,
      after: {
        ...found.bounty,
        amount: updated.amount,
        reason: updated.reason,
      },
      announcement,
    });
  }

  /**
   * For a photo-only edit, which stores no detail: the bounty as it still
   * is after the photo download, or `bountyNotActive` when it settled
   * meanwhile, like the detail edits answer.
   */
  private async recheckActive(
    bountyOption: string,
    bounty: LabelledBounty,
  ): Promise<LabelledBounty | { error: BountyErrorKind }> {
    const current = await this.lookup.find(bountyOption);
    return 'error' in current ? current : bounty;
  }

  /**
   * Stores the changed details, answering a bounty settled since it was
   * looked up with the lookup's error kind; any other failure propagates.
   */
  private async updateDetails(
    bountyId: number,
    changes: BountyDetailChanges,
  ): Promise<Bounty | { error: BountyErrorKind }> {
    try {
      return await this.bounties.updateDetails(bountyId, changes);
    } catch (error) {
      const kind = this.lookup.errorKindOf(error);
      if (kind === undefined) {
        throw error;
      }
      return { error: kind };
    }
  }
}
