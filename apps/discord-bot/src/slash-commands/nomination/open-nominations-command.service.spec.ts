import type { OpenNominationsRefusal } from '@blood-bowl-tracker/game-data';
import { NominationStagesService } from '@blood-bowl-tracker/game-data';
import { CompetitionsQueriesService } from '@blood-bowl-tracker/game-data-queries';
import { Test } from '@nestjs/testing';
import {
  ApplicationCommandOptionType,
  type AutocompleteInteraction,
  type ChatInputCommandInteraction,
  MessageFlags,
} from 'discord.js';
import { beforeEach, describe, expect, it } from 'vitest';
import type { DeepMockProxy, MockProxy } from 'vitest-mock-extended';
import { mock, mockDeep } from 'vitest-mock-extended';

import {
  OPEN_NOMINATIONS_ALREADY_AWARDED_MESSAGE,
  OPEN_NOMINATIONS_ALREADY_OPENED_MESSAGE,
  OPEN_NOMINATIONS_NO_PLAYED_MATCH_MESSAGE,
  OPEN_NOMINATIONS_NOT_ACCEPTING_MESSAGE,
  OPEN_NOMINATIONS_NOT_FOUND_MESSAGE,
} from '../../error-messages';
import { NominationStageCheckService } from '../../nominations/nomination-stage-check.service';
import { AutocompleteChoiceLabelService } from '../autocomplete-choice-label.service';
import { OptionIdService } from '../option-id.service';
import { SlashCommandRegistryService } from '../slash-command-registry.service';
import { OpenNominationsCommandService } from './open-nominations-command.service';

describe('OpenNominationsCommandService', () => {
  let service: OpenNominationsCommandService;
  let stageCheck: MockProxy<NominationStageCheckService>;
  let registry: MockProxy<SlashCommandRegistryService>;
  let stages: MockProxy<NominationStagesService>;
  let competitions: MockProxy<CompetitionsQueriesService>;
  let optionId: MockProxy<OptionIdService>;
  let choiceLabels: MockProxy<AutocompleteChoiceLabelService>;

  beforeEach(async () => {
    registry = mock<SlashCommandRegistryService>();
    stages = mock<NominationStagesService>();
    stageCheck = mock<NominationStageCheckService>();
    competitions = mock<CompetitionsQueriesService>();
    optionId = mock<OptionIdService>();
    choiceLabels = mock<AutocompleteChoiceLabelService>();
    const moduleRef = await Test.createTestingModule({
      providers: [
        OpenNominationsCommandService,
        { provide: SlashCommandRegistryService, useValue: registry },
        { provide: NominationStagesService, useValue: stages },
        { provide: NominationStageCheckService, useValue: stageCheck },
        { provide: CompetitionsQueriesService, useValue: competitions },
        { provide: OptionIdService, useValue: optionId },
        { provide: AutocompleteChoiceLabelService, useValue: choiceLabels },
      ],
    }).compile();
    service = moduleRef.get(OpenNominationsCommandService);
  });

  function interaction(): DeepMockProxy<ChatInputCommandInteraction> {
    const mocked = mockDeep<ChatInputCommandInteraction>();
    mocked.options.getString.mockReturnValue('32');
    return mocked;
  }

  it('registers /opennominations on module init', () => {
    service.onModuleInit();

    expect(registry.register).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'opennominations' }),
    );
  });

  it('takes one autocompleted competition and is for admins', () => {
    const command = service.buildCommand();

    expect(command.restrictedRole).toBe('admin');
    expect(command.options).toEqual([
      expect.objectContaining({
        name: 'competition',
        type: ApplicationCommandOptionType.String,
        required: true,
        autocomplete: true,
      }),
    ]);
  });

  it('defers before it writes, so no time limit can misreport it', () => {
    expect(service.buildCommand().deferEphemeral).toBe(true);
  });

  it('opens the chosen competition and says so privately', async () => {
    optionId.parse.mockReturnValue(32);
    stages.openByHand.mockResolvedValue({
      outcome: 'opened',
      competitionName: 'Major Season 32',
    });
    const chosen = interaction();

    await expect(service.buildCommand().execute(chosen)).resolves.toEqual({
      content: 'Nominations are now open for Major Season 32.',
      flags: MessageFlags.Ephemeral,
    });
    expect(chosen.options.getString).toHaveBeenCalledWith('competition', true);
    expect(optionId.parse).toHaveBeenCalledWith('32');
    expect(stages.openByHand).toHaveBeenCalledWith(32);
    expect(stageCheck.check).toHaveBeenCalledTimes(1);
    expect(stages.openByHand).toHaveBeenCalledBefore(stageCheck.check);
  });

  it('replies without waiting for the stage check', async () => {
    optionId.parse.mockReturnValue(32);
    stages.openByHand.mockResolvedValue({
      outcome: 'opened',
      competitionName: 'Major Season 32',
    });
    stageCheck.check.mockReturnValue(Promise.withResolvers<never>().promise);

    await expect(service.execute(interaction())).resolves.toEqual(
      expect.objectContaining({ flags: MessageFlags.Ephemeral }),
    );
  });

  it('answers a value that is no id as not found without opening anything', async () => {
    optionId.parse.mockReturnValue(undefined);

    await expect(service.execute(interaction())).resolves.toEqual({
      content: OPEN_NOMINATIONS_NOT_FOUND_MESSAGE,
      flags: MessageFlags.Ephemeral,
    });
    expect(stages.openByHand).not.toHaveBeenCalled();
  });

  it.each<[OpenNominationsRefusal, string]>([
    ['not_found', OPEN_NOMINATIONS_NOT_FOUND_MESSAGE],
    ['not_accepting', OPEN_NOMINATIONS_NOT_ACCEPTING_MESSAGE],
    ['already_opened', OPEN_NOMINATIONS_ALREADY_OPENED_MESSAGE],
    ['no_played_match', OPEN_NOMINATIONS_NO_PLAYED_MATCH_MESSAGE],
    ['already_awarded', OPEN_NOMINATIONS_ALREADY_AWARDED_MESSAGE],
  ])('explains a %s refusal privately', async (outcome, content) => {
    optionId.parse.mockReturnValue(32);
    stages.openByHand.mockResolvedValue({ outcome });

    await expect(service.execute(interaction())).resolves.toEqual({
      content,
      flags: MessageFlags.Ephemeral,
    });
    expect(stageCheck.check).not.toHaveBeenCalled();
  });

  it('suggests the unopened competitions matching the typed text', async () => {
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
    competitions.searchUnopenedForNominations.mockResolvedValue(rows);
    choiceLabels.datedScopeChoices.mockReturnValue(choices);
    const typing = mockDeep<AutocompleteInteraction>();
    typing.options.getFocused.mockReturnValue('Maj');

    await expect(
      service.buildCommand().autocomplete?.(typing),
    ).resolves.toEqual(choices);
    expect(competitions.searchUnopenedForNominations).toHaveBeenCalledWith(
      'Maj',
      25,
    );
    expect(choiceLabels.datedScopeChoices).toHaveBeenCalledWith(rows);
  });
});
