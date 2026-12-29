import type {
  CommandReply,
  SlashCommandDefinition,
} from '@blood-bowl-tracker/discord-client';
import type { NewNominationInput } from '@blood-bowl-tracker/game-data';
import { NominationCandidatesService } from '@blood-bowl-tracker/game-data-queries';
import { Injectable, OnModuleInit } from '@nestjs/common';
import type { ChatInputCommandInteraction } from 'discord.js';
import { ApplicationCommandOptionType, MessageFlags } from 'discord.js';

import {
  NOMINATE_BLANK_REASON_MESSAGE,
  NOMINATE_CLOSED_MESSAGE,
  NOMINATE_DEFERRED_MESSAGE,
  NOMINATE_MATCH_NOT_OFFERED_MESSAGE,
  NOMINATE_NOT_ELIGIBLE_MESSAGE,
  NOMINATE_PLAYER_NOT_PICKED_MESSAGE,
  NOMINATION_POST_FAILED_NOTE,
} from '../../error-messages';
import { NominationPostsService } from '../../nominations/nomination-posts.service';
import { MAX_NOMINATION_REASON_LENGTH } from '../../nominations/nomination-text.service';
import { OptionIdService } from '../option-id.service';
import { SlashCommandRegistryService } from '../slash-command-registry.service';
import { NominateAutocompleteService } from './nominate-autocomplete.service';
import { NominationPlayerOptionService } from './nomination-player-option.service';

type NominateRefusal =
  | 'player_not_picked'
  | 'blank_reason'
  | 'closed'
  | 'not_eligible'
  | 'match_not_offered';

/** What the reply says for each reason a nomination was not made. */
const REFUSAL_MESSAGES: Record<NominateRefusal, string> = {
  player_not_picked: NOMINATE_PLAYER_NOT_PICKED_MESSAGE,
  blank_reason: NOMINATE_BLANK_REASON_MESSAGE,
  closed: NOMINATE_CLOSED_MESSAGE,
  not_eligible: NOMINATE_NOT_ELIGIBLE_MESSAGE,
  match_not_offered: NOMINATE_MATCH_NOT_OFFERED_MESSAGE,
};

/** A checked nomination, with the names its confirmation uses. */
interface CheckedNomination {
  input: NewNominationInput;
  playerName: string;
  competitionName: string;
}

/**
 * The `/nominate` command: anyone nominates a player of a competition that
 * takes nominations. What the suggestions offered may have changed since, and
 * an option can be typed by hand, so everything is checked again here.
 * Deferred, since posting in the nominations channel can outlast Discord's
 * 3-second acknowledgement window.
 */
@Injectable()
export class NominateCommandService implements OnModuleInit {
  constructor(
    private readonly registry: SlashCommandRegistryService,
    private readonly candidates: NominationCandidatesService,
    private readonly posts: NominationPostsService,
    private readonly playerOption: NominationPlayerOptionService,
    private readonly optionId: OptionIdService,
    private readonly autocomplete: NominateAutocompleteService,
  ) {}

  onModuleInit(): void {
    this.registry.register(this.buildCommand());
  }

  buildCommand(): SlashCommandDefinition {
    return {
      name: 'nominate',
      description: 'Nominate a player for the Season MVP',
      actsAsInvoker: true,
      deferEphemeral: true,
      deferredMessage: NOMINATE_DEFERRED_MESSAGE,
      options: [
        {
          name: 'player',
          description: 'The player to nominate',
          type: ApplicationCommandOptionType.String,
          required: true,
          autocomplete: true,
        },
        {
          name: 'reason',
          description: 'Why the player deserves it',
          type: ApplicationCommandOptionType.String,
          required: true,
          // Discord enforces this on the option.
          maxLength: MAX_NOMINATION_REASON_LENGTH,
        },
        {
          name: 'match',
          description: 'The match it is about, if any; pick the player first',
          type: ApplicationCommandOptionType.String,
          required: false,
          autocomplete: true,
        },
      ],
      execute: (interaction) => this.execute(interaction),
      autocomplete: (interaction) => this.autocomplete.suggest(interaction),
    };
  }

  async execute(
    interaction: ChatInputCommandInteraction,
  ): Promise<CommandReply> {
    const checked = await this.check(interaction);
    if (typeof checked === 'string') {
      return this.reply(REFUSAL_MESSAGES[checked]);
    }
    const result = await this.posts.nominate(checked.input);
    // `duplicate` only ever answers the bot's own nominations, so anything but
    // a created one means the competition closed.
    if (result.outcome !== 'created') {
      return this.reply(REFUSAL_MESSAGES.closed);
    }
    const confirmation = `Nominated ${checked.playerName} for ${checked.competitionName}.`;
    return this.reply(
      result.channel === 'failed'
        ? `${confirmation}\n${NOMINATION_POST_FAILED_NOTE}`
        : confirmation,
    );
  }

  private async check(
    interaction: ChatInputCommandInteraction,
  ): Promise<CheckedNomination | NominateRefusal> {
    const picked = this.playerOption.parse(
      interaction.options.getString('player', true),
    );
    if (picked === undefined) {
      return 'player_not_picked';
    }
    const reason = interaction.options.getString('reason', true).trim();
    if (reason === '') {
      return 'blank_reason';
    }
    const { competitionId, playerId } = picked;
    const competition = (await this.candidates.listOpenCompetitions()).find(
      (open) => open.id === competitionId,
    );
    if (competition === undefined) {
      return 'closed';
    }
    const player = await this.candidates.findEligiblePlayer(
      competitionId,
      playerId,
    );
    if (player === undefined) {
      return 'not_eligible';
    }
    const matchOption = interaction.options.getString('match');
    const matchId =
      matchOption === null ? undefined : this.optionId.parse(matchOption);
    if (matchOption !== null) {
      const played = await this.candidates.findPlayerMatches(
        competitionId,
        playerId,
      );
      if (!played.some((match) => match.id === matchId)) {
        return 'match_not_offered';
      }
    }
    return {
      input: {
        competitionId,
        playerId,
        matchId,
        reason,
        nominatorDiscordUserId: interaction.user.id,
        byBot: false,
      },
      playerName: player.name,
      competitionName: competition.name,
    };
  }

  private reply(content: string): CommandReply {
    return { content, flags: MessageFlags.Ephemeral };
  }
}
