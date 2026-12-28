import { NominationsQueriesService } from '@blood-bowl-tracker/game-data-queries';
import { Test } from '@nestjs/testing';
import type {
  AutocompleteInteraction,
  ChatInputCommandInteraction,
} from 'discord.js';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock, mockDeep } from 'vitest-mock-extended';

import { NOMINATIONS_NONE_MESSAGE } from '../../error-messages';
import { AutocompleteChoiceLabelService } from '../autocomplete-choice-label.service';
import { OptionIdService } from '../option-id.service';
import { SlashCommandRegistryService } from '../slash-command-registry.service';
import { NominationListReplyService } from './nomination-list-reply.service';
import { NominationsCommandService } from './nominations-command.service';

describe('NominationsCommandService', () => {
  let service: NominationsCommandService;
  let registry: MockProxy<SlashCommandRegistryService>;
  let nominations: MockProxy<NominationsQueriesService>;
  let choiceLabels: MockProxy<AutocompleteChoiceLabelService>;
  let reply: MockProxy<NominationListReplyService>;

  beforeEach(async () => {
    registry = mock<SlashCommandRegistryService>();
    nominations = mock<NominationsQueriesService>();
    choiceLabels = mock<AutocompleteChoiceLabelService>();
    reply = mock<NominationListReplyService>();
    const moduleRef = await Test.createTestingModule({
      providers: [
        NominationsCommandService,
        OptionIdService,
        { provide: SlashCommandRegistryService, useValue: registry },
        { provide: NominationsQueriesService, useValue: nominations },
        { provide: AutocompleteChoiceLabelService, useValue: choiceLabels },
        { provide: NominationListReplyService, useValue: reply },
      ],
    }).compile();
    service = moduleRef.get(NominationsCommandService);
  });

  it('registers /nominations for everyone', () => {
    service.onModuleInit();

    const command = registry.register.mock.calls[0]?.[0];
    expect(command?.name).toBe('nominations');
    expect(command?.restrictedRole).toBeUndefined();
    expect(command?.options).toEqual([
      expect.objectContaining({
        name: 'competition',
        required: true,
        autocomplete: true,
      }),
    ]);
  });

  it.each([
    ['32', 32],
    ['Major', undefined],
  ])('shows the first page for %s', async (value, competitionId) => {
    const page = { content: 'a page' };
    reply.buildReply.mockResolvedValue(page);
    const interaction = mockDeep<ChatInputCommandInteraction>();
    interaction.options.getString.mockReturnValue(value);

    await expect(service.buildCommand().execute(interaction)).resolves.toEqual(
      page,
    );
    expect(reply.buildReply).toHaveBeenCalledWith({
      competitionId,
      page: 1,
      noneMessage: NOMINATIONS_NONE_MESSAGE,
    });
  });

  it('suggests the competitions that have nominations', async () => {
    const rows = [
      {
        id: 32,
        name: 'Major Season 32',
        leagueName: 'The Major',
        startDate: '2026-09-01',
        endDate: null,
      },
    ];
    const choices = [{ name: 'Major Season 32 (The Major)', value: '32' }];
    nominations.searchCompetitions.mockResolvedValue(rows);
    choiceLabels.datedScopeChoices.mockReturnValue(choices);
    const typing = mockDeep<AutocompleteInteraction>();
    typing.options.getFocused.mockReturnValue('Maj');

    await expect(
      service.buildCommand().autocomplete?.(typing),
    ).resolves.toEqual(choices);
    expect(nominations.searchCompetitions).toHaveBeenCalledWith('Maj', 25);
    expect(choiceLabels.datedScopeChoices).toHaveBeenCalledWith(rows);
  });
});
