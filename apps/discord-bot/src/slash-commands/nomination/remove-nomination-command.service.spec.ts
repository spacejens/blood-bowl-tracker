import type { RemoveNominationRefusal } from '@blood-bowl-tracker/game-data';
import { NominationsQueriesService } from '@blood-bowl-tracker/game-data-queries';
import { Test } from '@nestjs/testing';
import type {
  AutocompleteInteraction,
  ChatInputCommandInteraction,
} from 'discord.js';
import { MessageFlags } from 'discord.js';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock, mockDeep } from 'vitest-mock-extended';

import {
  REMOVE_NOMINATION_AWARDED_MESSAGE,
  REMOVE_NOMINATION_CLOSED_MESSAGE,
  REMOVE_NOMINATION_DEFERRED_MESSAGE,
  REMOVE_NOMINATION_NOT_FOUND_MESSAGE,
  REMOVE_NOMINATION_NOT_OWNER_MESSAGE,
  REMOVE_NOMINATION_POST_FAILED_NOTE,
} from '../../error-messages';
import { nominationDetail } from '../../nominations/nomination.test-helpers';
import { NominationPostsService } from '../../nominations/nomination-posts.service';
import { NominationTextService } from '../../nominations/nomination-text.service';
import { AutocompleteChoiceLabelService } from '../autocomplete-choice-label.service';
import { OptionIdService } from '../option-id.service';
import { SlashCommandRegistryService } from '../slash-command-registry.service';
import { NominationRemoverService } from './nomination-remover.service';
import { RemoveNominationCommandService } from './remove-nomination-command.service';

const caller = { discordUserId: '111', isAdmin: false };

function run(nomination = '5'): ChatInputCommandInteraction {
  const interaction = mockDeep<ChatInputCommandInteraction>();
  interaction.options.getString.mockReturnValue(nomination);
  return interaction;
}

const privately = (content: string) => ({
  content,
  flags: MessageFlags.Ephemeral,
});

describe('RemoveNominationCommandService', () => {
  let service: RemoveNominationCommandService;
  let registry: MockProxy<SlashCommandRegistryService>;
  let nominations: MockProxy<NominationsQueriesService>;
  let posts: MockProxy<NominationPostsService>;
  let remover: MockProxy<NominationRemoverService>;
  let choiceLabels: MockProxy<AutocompleteChoiceLabelService>;

  beforeEach(async () => {
    registry = mock<SlashCommandRegistryService>();
    nominations = mock<NominationsQueriesService>();
    nominations.findById.mockResolvedValue(nominationDetail());
    posts = mock<NominationPostsService>();
    posts.withdraw.mockResolvedValue({
      outcome: 'removed',
      channel: 'updated',
    });
    remover = mock<NominationRemoverService>();
    remover.of.mockReturnValue(caller);
    choiceLabels = mock<AutocompleteChoiceLabelService>();
    const moduleRef = await Test.createTestingModule({
      providers: [
        RemoveNominationCommandService,
        OptionIdService,
        NominationTextService,
        { provide: SlashCommandRegistryService, useValue: registry },
        { provide: NominationsQueriesService, useValue: nominations },
        { provide: NominationPostsService, useValue: posts },
        { provide: NominationRemoverService, useValue: remover },
        { provide: AutocompleteChoiceLabelService, useValue: choiceLabels },
      ],
    }).compile();
    service = moduleRef.get(RemoveNominationCommandService);
  });

  it('registers /removenomination for everyone, as acting for its invoker', () => {
    service.onModuleInit();

    const command = registry.register.mock.calls[0]?.[0];
    expect(command).toMatchObject({
      name: 'removenomination',
      actsAsInvoker: true,
      deferEphemeral: true,
      deferredMessage: REMOVE_NOMINATION_DEFERRED_MESSAGE,
    });
    expect(command?.restrictedRole).toBeUndefined();
    expect(command?.options).toEqual([
      expect.objectContaining({
        name: 'nomination',
        required: true,
        autocomplete: true,
      }),
    ]);
  });

  it('removes the nomination on behalf of the caller', async () => {
    const interaction = run();

    await expect(service.buildCommand().execute(interaction)).resolves.toEqual(
      privately('Removed a nomination of Griff for Major Season 32.'),
    );
    expect(remover.of).toHaveBeenCalledWith(interaction);
    expect(posts.withdraw).toHaveBeenCalledWith(5, caller);
  });

  it('says so when its post could not be deleted', async () => {
    posts.withdraw.mockResolvedValue({ outcome: 'removed', channel: 'failed' });

    await expect(service.execute(run())).resolves.toEqual(
      privately(
        `Removed a nomination of Griff for Major Season 32.\n${REMOVE_NOMINATION_POST_FAILED_NOTE}`,
      ),
    );
  });

  it('refuses a value that is no id without reading anything', async () => {
    await expect(service.execute(run('Griff'))).resolves.toEqual(
      privately(REMOVE_NOMINATION_NOT_FOUND_MESSAGE),
    );
    expect(nominations.findById).not.toHaveBeenCalled();
    expect(posts.withdraw).not.toHaveBeenCalled();
  });

  it('refuses a missing or already removed nomination', async () => {
    nominations.findById.mockResolvedValue(undefined);

    await expect(service.execute(run())).resolves.toEqual(
      privately(REMOVE_NOMINATION_NOT_FOUND_MESSAGE),
    );
    expect(posts.withdraw).not.toHaveBeenCalled();
  });

  it.each<[RemoveNominationRefusal, string]>([
    ['not_found', REMOVE_NOMINATION_NOT_FOUND_MESSAGE],
    ['not_owner', REMOVE_NOMINATION_NOT_OWNER_MESSAGE],
    ['closed', REMOVE_NOMINATION_CLOSED_MESSAGE],
    ['awarded', REMOVE_NOMINATION_AWARDED_MESSAGE],
  ])('explains a %s refusal', async (outcome, content) => {
    posts.withdraw.mockResolvedValue({ outcome });

    await expect(service.execute(run())).resolves.toEqual(privately(content));
  });

  it('suggests what the caller may remove', async () => {
    const choice = { name: 'a label', value: '5' };
    nominations.searchRemovable.mockResolvedValue([
      nominationDetail({ reason: 'Three\ntouchdowns' }),
    ]);
    choiceLabels.choice.mockReturnValue(choice);
    const typing = mockDeep<AutocompleteInteraction>();
    typing.options.getFocused.mockReturnValue('Gr');

    await expect(
      service.buildCommand().autocomplete?.(typing),
    ).resolves.toEqual([choice]);
    expect(remover.of).toHaveBeenCalledWith(typing);
    expect(nominations.searchRemovable).toHaveBeenCalledWith({
      prefix: 'Gr',
      limit: 25,
      by: caller,
    });
    expect(choiceLabels.choice).toHaveBeenCalledWith(
      5,
      'Griff',
      ' (Major Season 32): Three touchdowns',
    );
  });
});
