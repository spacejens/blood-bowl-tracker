import type {
  CommandReply,
  SlashCommandDefinition,
} from '@blood-bowl-tracker/discord-client';
import { BountiesService } from '@blood-bowl-tracker/game-data';
import { Injectable, OnModuleInit } from '@nestjs/common';
import type { ChatInputCommandInteraction } from 'discord.js';
import { ApplicationCommandOptionType } from 'discord.js';

import { BountyAnnouncementService } from '../../bounty-announcements/bounty-announcement.service';
import { BOUNTY_REMOVE_DEFERRED_MESSAGE } from '../../error-messages';
import { SlashCommandRegistryService } from '../slash-command-registry.service';
import { ActiveBountyLookupService } from './active-bounty-lookup.service';
import { BountyAutocompleteService } from './bounty-autocomplete.service';
import { BountyReplyService } from './bounty-reply.service';

/**
 * The `/removebounty` admin command: takes back an active bounty recorded by
 * mistake. The bounty is settled as removed, never deleted, because bounties
 * keep their history. Restricted to the deployment's `admin` role, and
 * deferred like `/addbounty`, since updating the bounties-channel
 * announcement can outlast Discord's 3-second acknowledgement window: the
 * `deferredMessage` shows at once, and the confirmation of what was removed,
 * or an error with nothing changed, replaces it. The confirmation notes when
 * the bounties-channel announcement could not be updated.
 */
@Injectable()
export class RemoveBountyCommandService implements OnModuleInit {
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
      name: 'removebounty',
      description: 'Admin: Remove an active bounty recorded by mistake',
      restrictedRole: 'admin',
      deferEphemeral: true,
      deferredMessage: BOUNTY_REMOVE_DEFERRED_MESSAGE,
      options: [
        {
          name: 'bounty',
          description: 'The active bounty to remove',
          type: ApplicationCommandOptionType.String,
          required: true,
          autocomplete: true,
        },
      ],
      execute: (interaction) => this.execute(interaction),
      autocomplete: (interaction) => this.autocomplete.resolve(interaction),
    };
  }

  async execute(
    interaction: ChatInputCommandInteraction,
  ): Promise<CommandReply> {
    const found = await this.lookup.find(
      interaction.options.getString('bounty', true),
    );
    if ('error' in found) {
      return this.reply.error(found.error);
    }
    try {
      await this.bounties.remove(found.bounty.id);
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
    return this.reply.removed(found.bounty, announcement);
  }
}
