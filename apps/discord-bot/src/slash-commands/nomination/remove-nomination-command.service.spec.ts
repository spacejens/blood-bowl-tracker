import type { RemoveNominationRefusal } from '@blood-bowl-tracker/game-data';
import { NominationsQueriesService } from '@blood-bowl-tracker/game-data-queries';
import { Test } from '@nestjs/testing';
import type {
  AutocompleteInteraction,
  ChatInputCommandInteraction,
} from 'discord.js';
import { MessageFlags } from 'discord.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock, mockDeep } from 'vitest-mock-extended';

import {
  REMOVE_NOMINATION_AWARDED_MESSAGE,
  REMOVE_NOMINATION_CLOSED_MESSAGE,
  REMOVE_NOMINATION_DEFERRED_MESSAGE,
  REMOVE_NOMINATION_NOT_FOUND_MESSAGE,
  REMOVE_NOMINATION_NOT_OWNER_MESSAGE,
  REMOVE_NOMINATION_POST_FAILED_NOTE,
  REMOVE_NOMINATION_UNAWARDED_MESSAGE,
} from '../../error-messages';
import { nominationDetail } from '../../nominations/nomination.test-helpers';
import { NominationPostsService } from '../../nominations/nomination-posts.service';
import { NominationStageCheckService } from '../../nominations/nomination-stage-check.service';
import { NominationTextService } from '../../nominations/nomination-text.service';
import { AutocompleteChoiceLabelService } from '../autocomplete-choice-label.service';
import { OptionIdService } from '../option-id.service';
import { SlashCommandRegistryService } from '../slash-command-registry.service';
import { NominationRemoverService } from './nomination-remover.service';
import { NominatorNamesService } from './nominator-names.service';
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
  let nominatorNames: MockProxy<NominatorNamesService>;
  let stageCheck: MockProxy<NominationStageCheckService>;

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
    nominatorNames = mock<NominatorNamesService>();
    stageCheck = mock<NominationStageCheckService>();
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
        { provide: NominatorNamesService, useValue: nominatorNames },
        { provide: NominationStageCheckService, useValue: stageCheck },
      ],
    }).compile();
    service = moduleRef.get(RemoveNominationCommandService);
    vi.useFakeTimers({ toFake: ['Date'] });
  });

  afterEach(() => {
    vi.useRealTimers();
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

  it('has the ballot updated after a removal, without waiting for it', async () => {
    stageCheck.check.mockReturnValue(Promise.withResolvers<never>().promise);

    await service.execute(run());

    expect(stageCheck.check).toHaveBeenCalledTimes(1);
    expect(posts.withdraw).toHaveBeenCalledBefore(stageCheck.check);
  });

  it('checks nothing when nothing was removed', async () => {
    posts.withdraw.mockResolvedValue({ outcome: 'closed' });

    await service.execute(run());

    expect(stageCheck.check).not.toHaveBeenCalled();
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
    ['unawarded', REMOVE_NOMINATION_UNAWARDED_MESSAGE],
  ])('explains a %s refusal', async (outcome, content) => {
    posts.withdraw.mockResolvedValue({ outcome });

    await expect(service.execute(run())).resolves.toEqual(privately(content));
  });

  /** What typing "Gr" in the option suggests. */
  async function suggest() {
    const typing = mockDeep<AutocompleteInteraction>();
    typing.guildId = 'guild-1';
    typing.options.getFocused.mockReturnValue('Gr');
    const choices = await service.buildCommand().autocomplete?.(typing);
    return { typing, choices };
  }

  it('suggests what the caller may remove, naming nobody', async () => {
    const choice = { name: 'a label', value: '5' };
    nominations.searchRemovable.mockResolvedValue([
      nominationDetail({ reason: 'Three\ntouchdowns' }),
    ]);
    choiceLabels.textChoice.mockReturnValue(choice);

    const { typing, choices } = await suggest();

    expect(choices).toEqual([choice]);
    expect(remover.of).toHaveBeenCalledWith(typing);
    expect(nominations.searchRemovable).toHaveBeenCalledWith({
      prefix: 'Gr',
      limit: 25,
      by: caller,
    });
    expect(choiceLabels.textChoice).toHaveBeenCalledWith('5', {
      name: 'Griff',
      suffix: ' (Major Season 32): Three touchdowns',
    });
    expect(nominatorNames.resolve).not.toHaveBeenCalled();
  });

  it('names the nominators to an administrator, where known', async () => {
    remover.of.mockReturnValue({ discordUserId: '111', isAdmin: true });
    nominations.searchRemovable.mockResolvedValue([
      nominationDetail({ nominatorDiscordUserId: '222', reason: 'Fouls' }),
      nominationDetail({
        id: 6,
        nominatorDiscordUserId: '333',
        reason: 'Fouls',
      }),
    ]);
    nominatorNames.resolve.mockResolvedValue(new Map([['222', 'Coach Bob']]));

    await suggest();

    expect(nominatorNames.resolve).toHaveBeenCalledWith(
      ['222', '333'],
      'guild-1',
      2000,
    );
    expect(choiceLabels.textChoice.mock.calls).toEqual([
      [
        '5',
        {
          name: 'Griff',
          qualifier: ', by Coach Bob',
          suffix: ' (Major Season 32): Fouls',
        },
      ],
      ['6', { name: 'Griff', suffix: ' (Major Season 32): Fouls' }],
    ]);
  });

  it.each([
    [1200, 800],
    [2500, -500],
  ])(
    'leaves the name lookups what a %s ms query left of the time budget',
    async (queryMs, leftMs) => {
      remover.of.mockReturnValue({ discordUserId: '111', isAdmin: true });
      nominations.searchRemovable.mockImplementation(() => {
        vi.advanceTimersByTime(queryMs);
        return Promise.resolve([
          nominationDetail({ nominatorDiscordUserId: '222' }),
        ]);
      });
      nominatorNames.resolve.mockResolvedValue(new Map());

      await suggest();

      expect(nominatorNames.resolve).toHaveBeenCalledWith(
        ['222'],
        'guild-1',
        leftMs,
      );
    },
  );
});
