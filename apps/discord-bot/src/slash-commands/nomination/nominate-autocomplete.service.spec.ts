import type {
  NominationCandidate,
  NominationMatch,
} from '@blood-bowl-tracker/game-data-queries';
import { NominationCandidatesService } from '@blood-bowl-tracker/game-data-queries';
import { Test } from '@nestjs/testing';
import type {
  AutocompleteFocusedOption,
  AutocompleteInteraction,
} from 'discord.js';
import { ApplicationCommandOptionType } from 'discord.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock, mockDeep } from 'vitest-mock-extended';

import { PlayerContextService } from '../../insights/player-context.service';
import { passthroughPlayerContext } from '../../insights/player-context-mock.test-helpers';
import { NominationTextService } from '../../nominations/nomination-text.service';
import { AutocompleteChoiceLabelService } from '../autocomplete-choice-label.service';
import { OptionIdService } from '../option-id.service';
import { NominateAutocompleteService } from './nominate-autocomplete.service';
import { NominationPlayerOptionService } from './nomination-player-option.service';

const major = { id: 32, name: 'Major Season 32' };
const cup = { id: 40, name: 'Winter Cup' };
const griff: NominationCandidate = { id: 7, name: 'Griff' };
const choice = { name: 'a label', value: 'a value' };

/** A user typing `value` into option `name`, with a player picked or not. */
function typing(
  name: 'player' | 'match',
  value: string,
  player: string | null = null,
): AutocompleteInteraction {
  const interaction = mockDeep<AutocompleteInteraction>();
  const focused: AutocompleteFocusedOption = {
    name,
    value,
    type: ApplicationCommandOptionType.String,
    focused: true,
  };
  // The deep mock types `getFocused` by its value-only overload.
  Object.assign(interaction.options, {
    getFocused: vi.fn().mockReturnValue(focused),
  });
  interaction.options.getString.mockReturnValue(player);
  return interaction;
}

function playedMatch(id: number, name: string): NominationMatch {
  return {
    id,
    name,
    playedAt: new Date('2026-12-01T18:00:00Z'),
    teamNames: ['Reavers', 'Gougers'],
  };
}

describe('NominateAutocompleteService', () => {
  let service: NominateAutocompleteService;
  let candidates: MockProxy<NominationCandidatesService>;
  let playerContext: MockProxy<PlayerContextService>;
  let choiceLabels: MockProxy<AutocompleteChoiceLabelService>;

  beforeEach(async () => {
    candidates = mock<NominationCandidatesService>();
    playerContext = passthroughPlayerContext(' (Blitzer)');
    choiceLabels = mock<AutocompleteChoiceLabelService>();
    choiceLabels.textChoice.mockReturnValue(choice);
    choiceLabels.choice.mockReturnValue(choice);
    const moduleRef = await Test.createTestingModule({
      providers: [
        NominateAutocompleteService,
        NominationPlayerOptionService,
        OptionIdService,
        NominationTextService,
        { provide: NominationCandidatesService, useValue: candidates },
        { provide: PlayerContextService, useValue: playerContext },
        { provide: AutocompleteChoiceLabelService, useValue: choiceLabels },
      ],
    }).compile();
    service = moduleRef.get(NominateAutocompleteService);
  });

  describe('player', () => {
    it('labels a player with their context when one competition is open', async () => {
      candidates.listOpenCompetitions.mockResolvedValue([major]);
      candidates.searchEligiblePlayers.mockResolvedValue([griff]);

      await expect(service.suggest(typing('player', 'Gr'))).resolves.toEqual([
        choice,
      ]);
      expect(candidates.searchEligiblePlayers).toHaveBeenCalledWith({
        competitionId: 32,
        prefix: 'Gr',
        limit: 25,
      });
      expect(choiceLabels.textChoice.mock.calls).toEqual([
        ['32:7', { name: 'Griff', qualifier: '', suffix: ' (Blitzer)' }],
      ]);
    });

    it('names the competition before the context when several are open', async () => {
      candidates.listOpenCompetitions.mockResolvedValue([major, cup]);
      candidates.searchEligiblePlayers.mockResolvedValue([griff]);

      await service.suggest(typing('player', 'Gr'));

      expect(choiceLabels.textChoice.mock.calls).toEqual([
        [
          '32:7',
          {
            name: 'Griff',
            qualifier: ' – Major Season 32',
            suffix: ' (Blitzer)',
          },
        ],
        [
          '40:7',
          { name: 'Griff', qualifier: ' – Winter Cup', suffix: ' (Blitzer)' },
        ],
      ]);
    });

    it('offers the first 25 names across the open competitions', async () => {
      candidates.listOpenCompetitions.mockResolvedValue([major, cup]);
      candidates.searchEligiblePlayers.mockResolvedValueOnce(
        Array.from({ length: 25 }, (_value, id) => ({
          id: id + 1,
          name: 'Morg',
        })),
      );
      candidates.searchEligiblePlayers.mockResolvedValueOnce([griff]);

      await service.suggest(typing('player', ''));

      const offered = playerContext.attachSuffixes.mock.calls[0]?.[0];
      expect(offered).toHaveLength(25);
      expect(offered?.[0]).toEqual({ ...griff, competition: cup });
    });

    it('offers nobody while no competition takes nominations', async () => {
      candidates.listOpenCompetitions.mockResolvedValue([]);

      await expect(service.suggest(typing('player', ''))).resolves.toEqual([]);
      expect(candidates.searchEligiblePlayers).not.toHaveBeenCalled();
    });
  });

  describe('match', () => {
    it.each([null, 'Griff'])(
      'offers nothing until a player is picked (%j)',
      async (player) => {
        await expect(
          service.suggest(typing('match', '', player)),
        ).resolves.toEqual([]);
        expect(candidates.findPlayerMatches).not.toHaveBeenCalled();
      },
    );

    it("labels the picked player's matches with date and teams", async () => {
      candidates.findPlayerMatches.mockResolvedValue([
        playedMatch(44, 'Final'),
      ]);

      await expect(
        service.suggest(typing('match', '', '32:7')),
      ).resolves.toEqual([choice]);
      expect(candidates.findPlayerMatches).toHaveBeenCalledWith(32, 7);
      expect(choiceLabels.choice.mock.calls).toEqual([
        [44, 'Final (2026-12-01)', ' Reavers – Gougers'],
      ]);
    });

    it('keeps the matches whose label contains the typed text', async () => {
      candidates.findPlayerMatches.mockResolvedValue([
        playedMatch(44, 'Final'),
        playedMatch(45, 'Round 1'),
      ]);

      await service.suggest(typing('match', 'ROUND', '32:7'));

      expect(choiceLabels.choice.mock.calls.map((call) => call[0])).toEqual([
        45,
      ]);
    });

    it('offers at most the 25 most recent matches', async () => {
      candidates.findPlayerMatches.mockResolvedValue(
        Array.from({ length: 26 }, (_value, id) => playedMatch(id + 1, 'M')),
      );

      const choices = await service.suggest(typing('match', '', '32:7'));

      expect(choices).toHaveLength(25);
      expect(choiceLabels.choice.mock.calls[0]?.[0]).toBe(1);
    });
  });
});
