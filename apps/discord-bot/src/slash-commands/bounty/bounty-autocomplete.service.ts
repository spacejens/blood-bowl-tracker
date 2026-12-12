import {
  BountiesQueriesService,
  PlayersQueriesService,
  TeamsQueriesService,
} from '@blood-bowl-tracker/game-data-queries';
import { Injectable } from '@nestjs/common';
import type { AutocompleteInteraction } from 'discord.js';

import { BountyPayerService } from '../../bounty-announcements/bounty-payer.service';
import { NumberFormatterService } from '../../shared/number-formatter.service';
import type { AutocompleteChoice } from '../autocomplete-choice-label.service';
import { AutocompleteChoiceLabelService } from '../autocomplete-choice-label.service';

/** Discord shows at most 25 autocomplete choices. */
const MAX_AUTOCOMPLETE_CHOICES = 25;

/**
 * The autocomplete shared by the three bounty admin commands. `player` and
 * `paid-by-team` are labelled the way `/deepdive` labels them. `bounty` offers only
 * active bounties, searched by their player's name, each labelled with the
 * paying team, amount and reason, cut to Discord's 100 characters from the
 * end. Every value is an id as a string.
 */
@Injectable()
export class BountyAutocompleteService {
  constructor(
    private readonly playersQueries: PlayersQueriesService,
    private readonly teamsQueries: TeamsQueriesService,
    private readonly bountiesQueries: BountiesQueriesService,
    private readonly choiceLabels: AutocompleteChoiceLabelService,
    private readonly numbers: NumberFormatterService,
    private readonly payer: BountyPayerService,
  ) {}

  async resolve(
    interaction: AutocompleteInteraction,
  ): Promise<AutocompleteChoice[]> {
    const focused = interaction.options.getFocused(true);
    if (focused.name === 'player') {
      const players = await this.playersQueries.searchByNamePrefix(
        focused.value,
        MAX_AUTOCOMPLETE_CHOICES,
      );
      return this.choiceLabels.playerChoices(players);
    }
    if (focused.name === 'paid-by-team') {
      const teams = await this.teamsQueries.searchByNamePrefix(
        focused.value,
        MAX_AUTOCOMPLETE_CHOICES,
      );
      return this.choiceLabels.teamChoices(teams);
    }
    if (focused.name === 'bounty') {
      const bounties =
        await this.bountiesQueries.searchActiveByPlayerNamePrefix(
          focused.value,
          MAX_AUTOCOMPLETE_CHOICES,
        );
      return bounties.map((bounty) =>
        this.choiceLabels.choice(
          bounty.id,
          bounty.playerName,
          ` (paid by ${this.payer.name(bounty.payingTeamName)}): ${this.numbers.gp(bounty.amount)}, ${bounty.reason}`,
        ),
      );
    }
    return [];
  }
}
