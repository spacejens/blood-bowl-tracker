import type { Bounty } from '@blood-bowl-tracker/db';
import type {
  CommandReply,
  SlashCommandDefinition,
} from '@blood-bowl-tracker/discord-client';
import type { BountyDetailChanges } from '@blood-bowl-tracker/game-data';
import { BountiesService } from '@blood-bowl-tracker/game-data';
import { Injectable, OnModuleInit } from '@nestjs/common';
import type { ChatInputCommandInteraction } from 'discord.js';
import { ApplicationCommandOptionType } from 'discord.js';

import { BountyAnnouncementService } from '../../bounty-announcements/bounty-announcement.service';
import { BOUNTY_EDIT_DEFERRED_MESSAGE } from '../../error-messages';
import { SlashCommandRegistryService } from '../slash-command-registry.service';
import { ActiveBountyLookupService } from './active-bounty-lookup.service';
import { BountyAutocompleteService } from './bounty-autocomplete.service';
import { MAX_BOUNTY_AMOUNT, MAX_BOUNTY_REASON_LENGTH } from './bounty-limits';
import { BountyReplyService } from './bounty-reply.service';

/**
 * The `/editbounty` admin command: changes an active bounty's amount and/or
 * reason, leaving everything else alone. Restricted to the deployment's
 * `admin` role, and deferred like `/addbounty`, since updating the
 * bounties-channel announcement can outlast Discord's 3-second
 * acknowledgement window: the `deferredMessage` shows at once, and the
 * confirmation showing old and new, or an error with nothing changed,
 * replaces it. The confirmation notes when the bounties-channel announcement
 * could not be updated.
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
  ) {}

  onModuleInit(): void {
    this.registry.register(this.buildCommand());
  }

  buildCommand(): SlashCommandDefinition {
    return {
      name: 'editbounty',
      description: "Admin: Change an active bounty's amount or reason",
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
    if (amount === null && reason === undefined) {
      return this.reply.error('nothingToEdit');
    }
    if (reason === '') {
      return this.reply.error('blankReason');
    }
    const found = await this.lookup.find(
      interaction.options.getString('bounty', true),
    );
    if ('error' in found) {
      return this.reply.error(found.error);
    }
    const changes = {
      ...(amount === null ? {} : { amount }),
      ...(reason === undefined ? {} : { reason }),
    } as BountyDetailChanges;
    let updated: Bounty;
    try {
      updated = await this.bounties.updateDetails(found.bounty.id, changes);
    } catch (error) {
      const kind = this.lookup.errorKindOf(error);
      if (kind === undefined) {
        throw error;
      }
      return this.reply.error(kind);
    }
    const announcement = await this.announcements.refresh(
      found.bounty.playerId,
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
}
