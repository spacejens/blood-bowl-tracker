import type {
  CommandReply,
  SlashCommandDefinition,
} from '@blood-bowl-tracker/discord-client';
import { NominationsQueriesService } from '@blood-bowl-tracker/game-data-queries';
import { Injectable, OnModuleInit } from '@nestjs/common';
import type {
  AutocompleteInteraction,
  ChatInputCommandInteraction,
} from 'discord.js';
import { ApplicationCommandOptionType } from 'discord.js';

import { NOMINATIONS_NONE_MESSAGE } from '../../error-messages';
import type { AutocompleteChoice } from '../autocomplete-choice-label.service';
import { AutocompleteChoiceLabelService } from '../autocomplete-choice-label.service';
import { OptionIdService } from '../option-id.service';
import { SlashCommandRegistryService } from '../slash-command-registry.service';
import { NominationListReplyService } from './nomination-list-reply.service';

/** Discord shows at most 25 autocomplete choices. */
const MAX_AUTOCOMPLETE_CHOICES = 25;

/** The `/nominations` command: lists a competition's nominations. */
@Injectable()
export class NominationsCommandService implements OnModuleInit {
  constructor(
    private readonly registry: SlashCommandRegistryService,
    private readonly nominations: NominationsQueriesService,
    private readonly optionId: OptionIdService,
    private readonly choiceLabels: AutocompleteChoiceLabelService,
    private readonly reply: NominationListReplyService,
  ) {}

  onModuleInit(): void {
    this.registry.register(this.buildCommand());
  }

  buildCommand(): SlashCommandDefinition {
    return {
      name: 'nominations',
      description: "List a competition's nominations",
      options: [
        {
          name: 'competition',
          description: 'The competition whose nominations to list',
          type: ApplicationCommandOptionType.String,
          required: true,
          autocomplete: true,
        },
      ],
      execute: (interaction) => this.execute(interaction),
      autocomplete: (interaction) => this.suggest(interaction),
    };
  }

  execute(interaction: ChatInputCommandInteraction): Promise<CommandReply> {
    return this.reply.buildReply({
      competitionId: this.optionId.parse(
        interaction.options.getString('competition', true),
      ),
      page: 1,
      noneMessage: NOMINATIONS_NONE_MESSAGE,
    });
  }

  private async suggest(
    interaction: AutocompleteInteraction,
  ): Promise<AutocompleteChoice[]> {
    return this.choiceLabels.datedScopeChoices(
      await this.nominations.searchCompetitions(
        interaction.options.getFocused(),
        MAX_AUTOCOMPLETE_CHOICES,
      ),
    );
  }
}
