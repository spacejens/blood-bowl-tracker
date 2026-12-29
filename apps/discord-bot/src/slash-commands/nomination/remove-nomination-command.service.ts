import type {
  CommandReply,
  SlashCommandDefinition,
} from '@blood-bowl-tracker/discord-client';
import type { RemoveNominationRefusal } from '@blood-bowl-tracker/game-data';
import { NominationsQueriesService } from '@blood-bowl-tracker/game-data-queries';
import { Injectable, OnModuleInit } from '@nestjs/common';
import type {
  AutocompleteInteraction,
  ChatInputCommandInteraction,
} from 'discord.js';
import { ApplicationCommandOptionType, MessageFlags } from 'discord.js';

import {
  REMOVE_NOMINATION_AWARDED_MESSAGE,
  REMOVE_NOMINATION_CLOSED_MESSAGE,
  REMOVE_NOMINATION_DEFERRED_MESSAGE,
  REMOVE_NOMINATION_NOT_FOUND_MESSAGE,
  REMOVE_NOMINATION_NOT_OWNER_MESSAGE,
  REMOVE_NOMINATION_POST_FAILED_NOTE,
  REMOVE_NOMINATION_UNAWARDED_MESSAGE,
} from '../../error-messages';
import { NominationPostsService } from '../../nominations/nomination-posts.service';
import { NominationStageCheckService } from '../../nominations/nomination-stage-check.service';
import { NominationTextService } from '../../nominations/nomination-text.service';
import type { AutocompleteChoice } from '../autocomplete-choice-label.service';
import { AutocompleteChoiceLabelService } from '../autocomplete-choice-label.service';
import { OptionIdService } from '../option-id.service';
import { SlashCommandRegistryService } from '../slash-command-registry.service';
import { NominationRemoverService } from './nomination-remover.service';
import { NominatorNamesService } from './nominator-names.service';

/** Discord shows at most 25 autocomplete choices. */
const MAX_AUTOCOMPLETE_CHOICES = 25;

/**
 * How long building the suggestions may take before names are left out.
 * Discord waits 3 seconds for an autocomplete answer.
 */
const SUGGESTION_BUDGET_MS = 2_000;

/** What the reply says for each reason a nomination was not removed. */
const REFUSAL_MESSAGES: Record<RemoveNominationRefusal, string> = {
  not_found: REMOVE_NOMINATION_NOT_FOUND_MESSAGE,
  not_owner: REMOVE_NOMINATION_NOT_OWNER_MESSAGE,
  closed: REMOVE_NOMINATION_CLOSED_MESSAGE,
  awarded: REMOVE_NOMINATION_AWARDED_MESSAGE,
  unawarded: REMOVE_NOMINATION_UNAWARDED_MESSAGE,
};

/**
 * The `/removenomination` command: people take back their own nominations,
 * and league administrators anyone's. Who may remove what is decided when the
 * nomination is removed, whatever the suggestions offered. Deferred, since
 * deleting the nomination's post can outlast Discord's 3-second
 * acknowledgement window.
 */
@Injectable()
export class RemoveNominationCommandService implements OnModuleInit {
  constructor(
    private readonly registry: SlashCommandRegistryService,
    private readonly nominations: NominationsQueriesService,
    private readonly posts: NominationPostsService,
    private readonly remover: NominationRemoverService,
    private readonly optionId: OptionIdService,
    private readonly choiceLabels: AutocompleteChoiceLabelService,
    private readonly text: NominationTextService,
    private readonly nominatorNames: NominatorNamesService,
    private readonly stageCheck: NominationStageCheckService,
  ) {}

  onModuleInit(): void {
    this.registry.register(this.buildCommand());
  }

  buildCommand(): SlashCommandDefinition {
    return {
      name: 'removenomination',
      description: 'Take back a nomination',
      actsAsInvoker: true,
      deferEphemeral: true,
      deferredMessage: REMOVE_NOMINATION_DEFERRED_MESSAGE,
      options: [
        {
          name: 'nomination',
          description: 'The nomination to remove',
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
      interaction.options.getString('nomination', true),
    );
    // Read before the removal, which hides the names the reply confirms.
    const nomination =
      id === undefined ? undefined : await this.nominations.findById(id);
    if (nomination === undefined) {
      return this.reply(REFUSAL_MESSAGES.not_found);
    }
    const result = await this.posts.withdraw(
      nomination.id,
      this.remover.of(interaction),
    );
    if (result.outcome !== 'removed') {
      return this.reply(REFUSAL_MESSAGES[result.outcome]);
    }
    // Takes the nomination off the ballot if voting is under way. Not awaited:
    // it never rejects, and may have to wait for a check in progress.
    void this.stageCheck.check();
    const confirmation = `Removed a nomination of ${nomination.playerName} for ${nomination.competitionName}.`;
    return this.reply(
      result.channel === 'failed'
        ? `${confirmation}\n${REMOVE_NOMINATION_POST_FAILED_NOTE}`
        : confirmation,
    );
  }

  private async suggest(
    interaction: AutocompleteInteraction,
  ): Promise<AutocompleteChoice[]> {
    const deadline = Date.now() + SUGGESTION_BUDGET_MS;
    const by = this.remover.of(interaction);
    const removable = await this.nominations.searchRemovable({
      prefix: interaction.options.getFocused(),
      limit: MAX_AUTOCOMPLETE_CHOICES,
      by,
    });
    // Only an administrator is offered other people's nominations.
    const names = by.isAdmin
      ? await this.nominatorNames.resolve(
          removable.map((nomination) => nomination.nominatorDiscordUserId),
          interaction.guildId,
          deadline - Date.now(),
        )
      : new Map<string, string>();
    return removable.map((nomination) => {
      const name = names.get(nomination.nominatorDiscordUserId);
      return this.choiceLabels.textChoice(String(nomination.id), {
        name: nomination.playerName,
        ...(name !== undefined && { qualifier: `, by ${name}` }),
        suffix: ` (${nomination.competitionName}): ${this.text.reason(nomination.reason)}`,
      });
    });
  }

  private reply(content: string): CommandReply {
    return { content, flags: MessageFlags.Ephemeral };
  }
}
