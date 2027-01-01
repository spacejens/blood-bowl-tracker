import type {
  CommandReply,
  SlashCommandDefinition,
} from '@blood-bowl-tracker/discord-client';
import type {
  OpenNominationsRefusal,
  OpenNominationsResult,
} from '@blood-bowl-tracker/game-data';
import { NominationStagesService } from '@blood-bowl-tracker/game-data';
import { CompetitionsQueriesService } from '@blood-bowl-tracker/game-data-queries';
import { Injectable, OnModuleInit } from '@nestjs/common';
import {
  ApplicationCommandOptionType,
  type AutocompleteInteraction,
  type ChatInputCommandInteraction,
  MessageFlags,
} from 'discord.js';

import {
  OPEN_NOMINATIONS_ALREADY_AWARDED_MESSAGE,
  OPEN_NOMINATIONS_ALREADY_OPENED_MESSAGE,
  OPEN_NOMINATIONS_NO_PLAYED_MATCH_MESSAGE,
  OPEN_NOMINATIONS_NOT_ACCEPTING_MESSAGE,
  OPEN_NOMINATIONS_NOT_FOUND_MESSAGE,
} from '../../error-messages';
import { NominationStageCheckService } from '../../nominations/nomination-stage-check.service';
import type { AutocompleteChoice } from '../autocomplete-choice-label.service';
import { AutocompleteChoiceLabelService } from '../autocomplete-choice-label.service';
import { OptionIdService } from '../option-id.service';
import { SlashCommandRegistryService } from '../slash-command-registry.service';

/** Discord shows at most 25 autocomplete choices. */
const MAX_AUTOCOMPLETE_CHOICES = 25;

/** What the reply says for each reason nominations were not opened. */
const REFUSAL_MESSAGES: Record<OpenNominationsRefusal, string> = {
  not_found: OPEN_NOMINATIONS_NOT_FOUND_MESSAGE,
  not_accepting: OPEN_NOMINATIONS_NOT_ACCEPTING_MESSAGE,
  already_opened: OPEN_NOMINATIONS_ALREADY_OPENED_MESSAGE,
  no_played_match: OPEN_NOMINATIONS_NO_PLAYED_MATCH_MESSAGE,
  already_awarded: OPEN_NOMINATIONS_ALREADY_AWARDED_MESSAGE,
};

/**
 * The `/opennominations` admin command: opens a competition for nominations
 * when no live import did. It accepts a season whose final and bronze match
 * are already played, whose normal grace period then starts at once.
 */
@Injectable()
export class OpenNominationsCommandService implements OnModuleInit {
  constructor(
    private readonly registry: SlashCommandRegistryService,
    private readonly stages: NominationStagesService,
    private readonly stageCheck: NominationStageCheckService,
    private readonly competitions: CompetitionsQueriesService,
    private readonly optionId: OptionIdService,
    private readonly choiceLabels: AutocompleteChoiceLabelService,
  ) {}

  onModuleInit(): void {
    this.registry.register(this.buildCommand());
  }

  buildCommand(): SlashCommandDefinition {
    return {
      name: 'opennominations',
      description: 'Admin: Open a competition for nominations',
      restrictedRole: 'admin',
      // It writes, so the auto-deferral's time limit could report a failure
      // for nominations that were opened.
      deferEphemeral: true,
      options: [
        {
          name: 'competition',
          description: 'The competition to open',
          type: ApplicationCommandOptionType.String,
          required: true,
          autocomplete: true,
        },
      ],
      execute: (interaction) => this.execute(interaction),
      autocomplete: (interaction) => this.suggest(interaction),
    };
  }

  async execute(
    interaction: ChatInputCommandInteraction,
  ): Promise<CommandReply> {
    const id = this.optionId.parse(
      interaction.options.getString('competition', true),
    );
    const result: OpenNominationsResult =
      id === undefined
        ? { outcome: 'not_found' }
        : await this.stages.openByHand(id);
    if (result.outcome === 'opened') {
      // Not awaited: the check also sends announcements and posts, which can
      // take minutes, and the reply need not wait for them. It never rejects.
      void this.stageCheck.check();
    }
    return {
      content:
        result.outcome === 'opened'
          ? `Nominations are now open for ${result.competitionName}.`
          : REFUSAL_MESSAGES[result.outcome],
      flags: MessageFlags.Ephemeral,
    };
  }

  private async suggest(
    interaction: AutocompleteInteraction,
  ): Promise<AutocompleteChoice[]> {
    return this.choiceLabels.datedScopeChoices(
      await this.competitions.searchUnopenedForNominations(
        interaction.options.getFocused(),
        MAX_AUTOCOMPLETE_CHOICES,
      ),
    );
  }
}
