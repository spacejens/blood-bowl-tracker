import type { LabelledBounty } from '@blood-bowl-tracker/game-data-queries';
import {
  BountiesQueriesService,
  PlayersQueriesService,
  TeamsQueriesService,
} from '@blood-bowl-tracker/game-data-queries';
import { Test } from '@nestjs/testing';
import type { AutocompleteInteraction } from 'discord.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { BountyPayerService } from '../../bounty-announcements/bounty-payer.service';
import { NumberFormatterService } from '../../shared/number-formatter.service';
import { AutocompleteChoiceLabelService } from '../autocomplete-choice-label.service';
import { BountyAutocompleteService } from './bounty-autocomplete.service';

function focused(name: string, value: string): AutocompleteInteraction {
  return {
    options: {
      getFocused: vi.fn((full?: boolean) =>
        full ? { name, value, type: 3, focused: true } : value,
      ),
    },
  } as unknown as AutocompleteInteraction;
}

const BOUNTY: LabelledBounty = {
  id: 7,
  playerId: 2,
  playerName: 'Grim',
  payingTeamName: 'Reavers',
  amount: 50000,
  reason: 'Killed our thrower',
  outcome: 'active',
};

describe('BountyAutocompleteService', () => {
  let service: BountyAutocompleteService;
  let players: MockProxy<PlayersQueriesService>;
  let teams: MockProxy<TeamsQueriesService>;
  let bounties: MockProxy<BountiesQueriesService>;
  let labels: MockProxy<AutocompleteChoiceLabelService>;
  let numbers: MockProxy<NumberFormatterService>;

  beforeEach(async () => {
    players = mock<PlayersQueriesService>();
    teams = mock<TeamsQueriesService>();
    bounties = mock<BountiesQueriesService>();
    labels = mock<AutocompleteChoiceLabelService>();
    numbers = mock<NumberFormatterService>();
    const moduleRef = await Test.createTestingModule({
      providers: [
        BountyAutocompleteService,
        { provide: PlayersQueriesService, useValue: players },
        { provide: TeamsQueriesService, useValue: teams },
        { provide: BountiesQueriesService, useValue: bounties },
        { provide: AutocompleteChoiceLabelService, useValue: labels },
        { provide: NumberFormatterService, useValue: numbers },
        BountyPayerService,
      ],
    }).compile();
    service = moduleRef.get(BountyAutocompleteService);
  });

  it('suggests players labelled as /deepdive labels them', async () => {
    const rows = [{ id: 2, name: 'Grim' }];
    const choices = [{ name: 'Grim (Blitzer, Reavers)', value: '2' }];
    players.searchByNamePrefix.mockResolvedValue(rows);
    labels.playerChoices.mockResolvedValue(choices);

    await expect(service.resolve(focused('player', 'Gr'))).resolves.toBe(
      choices,
    );
    expect(players.searchByNamePrefix).toHaveBeenCalledWith('Gr', 25);
    expect(labels.playerChoices).toHaveBeenCalledWith(rows);
  });

  it('suggests paying teams', async () => {
    const rows = [{ id: 4, name: 'Reavers' }];
    const choices = [{ name: 'Reavers (Orc)', value: '4' }];
    teams.searchByNamePrefix.mockResolvedValue(rows);
    labels.teamChoices.mockResolvedValue(choices);

    await expect(service.resolve(focused('paid-by-team', 'Re'))).resolves.toBe(
      choices,
    );
    expect(teams.searchByNamePrefix).toHaveBeenCalledWith('Re', 25);
  });

  it('suggests active bounties labelled with paying team, amount and reason', async () => {
    bounties.searchActiveByPlayerNamePrefix.mockResolvedValue([BOUNTY]);
    numbers.gp.mockReturnValue('50,000 gp');
    const choice = { name: 'label', value: '7' };
    labels.choice.mockReturnValue(choice);

    await expect(service.resolve(focused('bounty', 'Gr'))).resolves.toEqual([
      choice,
    ]);
    expect(bounties.searchActiveByPlayerNamePrefix).toHaveBeenCalledWith(
      'Gr',
      25,
    );
    expect(labels.choice).toHaveBeenCalledWith(
      7,
      'Grim',
      ' (paid by Reavers): 50,000 gp, Killed our thrower',
    );
  });

  it('labels a bounty with no paying team as paid by a mysterious stranger', async () => {
    bounties.searchActiveByPlayerNamePrefix.mockResolvedValue([
      { ...BOUNTY, payingTeamName: null },
    ]);
    numbers.gp.mockReturnValue('50,000 gp');
    labels.choice.mockReturnValue({ name: 'label', value: '7' });

    await service.resolve(focused('bounty', 'Gr'));

    expect(labels.choice).toHaveBeenCalledWith(
      7,
      'Grim',
      ' (paid by a mysterious stranger): 50,000 gp, Killed our thrower',
    );
  });

  it('suggests nothing for any other option', async () => {
    await expect(service.resolve(focused('amount', '5'))).resolves.toEqual([]);
  });
});
