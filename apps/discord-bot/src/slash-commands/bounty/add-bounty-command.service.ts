import type {
  CommandReply,
  MessagePhoto,
  SlashCommandDefinition,
} from '@blood-bowl-tracker/discord-client';
import { BountiesService } from '@blood-bowl-tracker/game-data';
import type { PlayerDetail } from '@blood-bowl-tracker/game-data-queries';
import {
  BountiesQueriesService,
  PlayersQueriesService,
  TeamsQueriesService,
} from '@blood-bowl-tracker/game-data-queries';
import { EraEndDateService } from '@blood-bowl-tracker/game-rules';
import { Injectable, OnModuleInit } from '@nestjs/common';
import type { Attachment, ChatInputCommandInteraction } from 'discord.js';
import { ApplicationCommandOptionType } from 'discord.js';

import { BountyAnnouncementService } from '../../bounty-announcements/bounty-announcement.service';
import { DiscordBotConfigService } from '../../discord-bot-config.service';
import { BOUNTY_ADD_DEFERRED_MESSAGE } from '../../error-messages';
import { ClockService } from '../../shared/clock.service';
import { SlashCommandRegistryService } from '../slash-command-registry.service';
import { BountyAutocompleteService } from './bounty-autocomplete.service';
import { MAX_BOUNTY_AMOUNT, MAX_BOUNTY_REASON_LENGTH } from './bounty-limits';
import { BountyOptionIdService } from './bounty-option-id.service';
import { BountyPhotoService } from './bounty-photo.service';
import type { BountyErrorKind } from './bounty-reply.service';
import { BountyReplyService } from './bounty-reply.service';

/** What a valid `/addbounty` resolves to before anything is stored. */
interface AddBountyTarget {
  player: PlayerDetail;
  payingTeamName: string;
  payingTeamEraId: number;
}

/**
 * The `/addbounty` admin command: puts a new bounty on a player, paid by
 * another team's team era in the player's era. It never replaces an existing
 * bounty, and the bounty it records has no external id. Restricted to the
 * deployment's `admin` role, and deferred: storing the bounty and then
 * updating its bounties-channel announcement can outlast Discord's 3-second
 * acknowledgement window, and a command that seemed to fail after storing
 * its bounty would invite a duplicate rerun. The dispatcher therefore
 * acknowledges at once with the `deferredMessage`, which the confirmation,
 * or an error with nothing stored, then replaces. The confirmation notes
 * when the bounties-channel announcement could not be updated.
 *
 * An optional `photo` attachment is shown on the player's wanted
 * announcement. When a bounties channel is configured, a player without an
 * announcement needs one; for an announced player it replaces the current
 * photo. With no bounties channel there is no announcement to show a photo
 * on, so none is required. The photo is checked and downloaded before the
 * bounty is stored, so an unusable photo leaves nothing stored.
 */
@Injectable()
export class AddBountyCommandService implements OnModuleInit {
  constructor(
    private readonly registry: SlashCommandRegistryService,
    private readonly playersQueries: PlayersQueriesService,
    private readonly teamsQueries: TeamsQueriesService,
    private readonly bountiesQueries: BountiesQueriesService,
    private readonly bounties: BountiesService,
    private readonly announcements: BountyAnnouncementService,
    private readonly reply: BountyReplyService,
    private readonly optionId: BountyOptionIdService,
    private readonly autocomplete: BountyAutocompleteService,
    private readonly photos: BountyPhotoService,
    private readonly config: DiscordBotConfigService,
    private readonly eraEndDate: EraEndDateService,
    private readonly clock: ClockService,
  ) {}

  onModuleInit(): void {
    this.registry.register(this.buildCommand());
  }

  buildCommand(): SlashCommandDefinition {
    return {
      name: 'addbounty',
      description: 'Admin: Put a bounty on a player',
      restrictedRole: 'admin',
      deferEphemeral: true,
      deferredMessage: BOUNTY_ADD_DEFERRED_MESSAGE,
      options: [
        {
          name: 'player',
          description: 'The player the bounty is on',
          type: ApplicationCommandOptionType.String,
          required: true,
          autocomplete: true,
        },
        {
          name: 'paid-by-team',
          description:
            "The team that pays the bounty (not the player's own team)",
          type: ApplicationCommandOptionType.String,
          required: true,
          autocomplete: true,
        },
        {
          name: 'amount',
          description: 'The bounty in gold coins',
          type: ApplicationCommandOptionType.Integer,
          required: true,
          minValue: 1,
          maxValue: MAX_BOUNTY_AMOUNT,
        },
        {
          name: 'reason',
          description: 'Why the bounty is put up',
          type: ApplicationCommandOptionType.String,
          required: true,
          maxLength: MAX_BOUNTY_REASON_LENGTH,
        },
        {
          name: 'photo',
          description:
            "A photo of the player for the wanted post (required for the player's first bounty)",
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
    const reason = interaction.options.getString('reason', true).trim();
    if (reason === '') {
      return this.reply.error('blankReason');
    }
    const target = await this.resolveTarget({
      playerValue: interaction.options.getString('player', true),
      teamValue: interaction.options.getString('paid-by-team', true),
    });
    if ('error' in target) {
      return this.reply.error(target.error);
    }
    const photo = await this.resolvePhoto({
      playerId: target.player.id,
      attachment: interaction.options.getAttachment('photo'),
    });
    if ('error' in photo) {
      return this.reply.error(photo.error);
    }
    const bounty = await this.bounties.create({
      playerId: target.player.id,
      payingTeamEraId: target.payingTeamEraId,
      amount: interaction.options.getInteger('amount', true),
      reason,
    });
    const announcement = await this.announcements.refresh(target.player.id, {
      photo: photo.photo,
    });
    return this.reply.added(
      {
        playerName: target.player.name,
        payingTeamName: target.payingTeamName,
        amount: bounty.amount,
        reason: bounty.reason,
      },
      announcement,
    );
  }

  /**
   * The photo for the player's announcement: the attached one, downloaded,
   * or none. A player with no announcement yet needs one when a bounties
   * channel is configured, since their wanted post would otherwise have no
   * photo; an announced player keeps theirs unless a new one is attached.
   */
  private async resolvePhoto(request: {
    playerId: number;
    attachment: Attachment | null;
  }): Promise<{ photo?: MessagePhoto } | { error: BountyErrorKind }> {
    if (request.attachment !== null) {
      return this.photos.download(request.attachment);
    }
    if (this.config.getBountiesDiscordChannelId() === undefined) {
      return {};
    }
    const announced = await this.bountiesQueries.findAnnouncementMessageId(
      request.playerId,
    );
    return announced === undefined ? { error: 'photoRequired' } : {};
  }

  /**
   * Checks the player and paying team in the order an admin would fix them:
   * the player exists and can still be killed (alive and in an era that has
   * not ended: its last day is not yet past), the team exists and is not
   * the player's own, and the team played in the player's era.
   */
  private async resolveTarget(values: {
    playerValue: string;
    teamValue: string;
  }): Promise<AddBountyTarget | { error: BountyErrorKind }> {
    const playerId = this.optionId.parse(values.playerValue);
    const player =
      playerId === undefined
        ? undefined
        : await this.playersQueries.findById(playerId);
    if (player === undefined) {
      return { error: 'playerNotFound' };
    }
    if (player.status === 'dead' || player.status === 'retired') {
      return { error: 'playerGone' };
    }
    if (this.eraEndDate.hasEnded(player.eraEndDate, this.clock.now())) {
      return { error: 'eraEnded' };
    }
    const teamId = this.optionId.parse(values.teamValue);
    const team =
      teamId === undefined
        ? undefined
        : await this.teamsQueries.findById(teamId);
    if (team === undefined) {
      return { error: 'teamNotFound' };
    }
    if (team.id === player.teamId) {
      return { error: 'sameTeam' };
    }
    const payingTeamEraId = await this.bountiesQueries.findTeamEraId({
      teamId: team.id,
      eraId: player.eraId,
    });
    if (payingTeamEraId === undefined) {
      return { error: 'noTeamEra' };
    }
    return { player, payingTeamName: team.name, payingTeamEraId };
  }
}
