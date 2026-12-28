import { NominationCandidatesService } from '@blood-bowl-tracker/game-data-queries';
import { Injectable } from '@nestjs/common';
import type { AutocompleteInteraction } from 'discord.js';

import { PlayerContextService } from '../../insights/player-context.service';
import { NominationTextService } from '../../nominations/nomination-text.service';
import type { AutocompleteChoice } from '../autocomplete-choice-label.service';
import { AutocompleteChoiceLabelService } from '../autocomplete-choice-label.service';
import { NominationPlayerOptionService } from './nomination-player-option.service';

/** Discord shows at most 25 autocomplete choices. */
const MAX_AUTOCOMPLETE_CHOICES = 25;

/** Suggests the players and matches `/nominate` accepts right now. */
@Injectable()
export class NominateAutocompleteService {
  constructor(
    private readonly candidates: NominationCandidatesService,
    private readonly playerContext: PlayerContextService,
    private readonly playerOption: NominationPlayerOptionService,
    private readonly choiceLabels: AutocompleteChoiceLabelService,
    private readonly text: NominationTextService,
  ) {}

  async suggest(
    interaction: AutocompleteInteraction,
  ): Promise<AutocompleteChoice[]> {
    const focused = interaction.options.getFocused(true);
    return focused.name === 'match'
      ? this.matches(interaction.options.getString('player'), focused.value)
      : this.players(focused.value);
  }

  private async players(prefix: string): Promise<AutocompleteChoice[]> {
    const open = await this.candidates.listOpenCompetitions();
    const found = await Promise.all(
      open.map(async (competition) => {
        const players = await this.candidates.searchEligiblePlayers({
          competitionId: competition.id,
          prefix,
          limit: MAX_AUTOCOMPLETE_CHOICES,
        });
        return players.map((player) => ({ ...player, competition }));
      }),
    );
    // Each competition's players come sorted; together they need it again.
    const offered = found
      .flat()
      .toSorted((a, b) => a.name.localeCompare(b.name))
      .slice(0, MAX_AUTOCOMPLETE_CHOICES);
    const decorated = await this.playerContext.attachSuffixes(
      offered,
      (player) => player.id,
      {
        includePosition: true,
        includeTeam: true,
        includeRace: true,
        includeEra: true,
        includeCoach: true,
      },
    );
    return decorated.map(({ id, name, competition, contextSuffix }) =>
      this.choiceLabels.textChoice(
        this.playerOption.format({
          competitionId: competition.id,
          playerId: id,
        }),
        {
          name,
          qualifier: open.length > 1 ? ` – ${competition.name}` : '',
          suffix: contextSuffix,
        },
      ),
    );
  }

  /** The matches whose label contains `typed`; none until a player is picked. */
  private async matches(
    player: string | null,
    typed: string,
  ): Promise<AutocompleteChoice[]> {
    const picked =
      player === null ? undefined : this.playerOption.parse(player);
    if (picked === undefined) {
      return [];
    }
    const played = await this.candidates.findPlayerMatches(
      picked.competitionId,
      picked.playerId,
    );
    const wanted = typed.toLowerCase();
    return played
      .map((match) => ({
        id: match.id,
        name: this.text.match(match.name, match.playedAt),
        teams: ` ${match.teamNames.join(' – ')}`,
      }))
      .filter(({ name, teams }) =>
        `${name}${teams}`.toLowerCase().includes(wanted),
      )
      .slice(0, MAX_AUTOCOMPLETE_CHOICES)
      .map(({ id, name, teams }) => this.choiceLabels.choice(id, name, teams));
  }
}
