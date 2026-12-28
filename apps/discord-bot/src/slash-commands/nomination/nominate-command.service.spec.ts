import { NominationCandidatesService } from '@blood-bowl-tracker/game-data-queries';
import { Test } from '@nestjs/testing';
import type {
  AutocompleteInteraction,
  ChatInputCommandInteraction,
} from 'discord.js';
import { ApplicationCommandOptionType, MessageFlags } from 'discord.js';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock, mockDeep } from 'vitest-mock-extended';

import {
  NOMINATE_BLANK_REASON_MESSAGE,
  NOMINATE_CLOSED_MESSAGE,
  NOMINATE_DEFERRED_MESSAGE,
  NOMINATE_MATCH_NOT_OFFERED_MESSAGE,
  NOMINATE_NOT_ELIGIBLE_MESSAGE,
  NOMINATE_PLAYER_NOT_PICKED_MESSAGE,
  NOMINATION_POST_FAILED_NOTE,
} from '../../error-messages';
import { NominationPostsService } from '../../nominations/nomination-posts.service';
import { OptionIdService } from '../option-id.service';
import { SlashCommandRegistryService } from '../slash-command-registry.service';
import { NominateAutocompleteService } from './nominate-autocomplete.service';
import { NominateCommandService } from './nominate-command.service';
import { NominationPlayerOptionService } from './nomination-player-option.service';

interface Options {
  player?: string;
  reason?: string;
  match?: string;
}

/** User 111 running the command, for a valid player and reason by default. */
function run(options: Options = {}): ChatInputCommandInteraction {
  const given = new Map(
    Object.entries({ player: '32:7', reason: 'Three touchdowns', ...options }),
  );
  const interaction = mockDeep<ChatInputCommandInteraction>();
  interaction.user.id = '111';
  interaction.options.getString.mockImplementation(
    (name) => given.get(name) ?? null,
  );
  return interaction;
}

const privately = (content: string) => ({
  content,
  flags: MessageFlags.Ephemeral,
});

describe('NominateCommandService', () => {
  let service: NominateCommandService;
  let registry: MockProxy<SlashCommandRegistryService>;
  let candidates: MockProxy<NominationCandidatesService>;
  let posts: MockProxy<NominationPostsService>;
  let autocomplete: MockProxy<NominateAutocompleteService>;

  beforeEach(async () => {
    registry = mock<SlashCommandRegistryService>();
    candidates = mock<NominationCandidatesService>();
    candidates.listOpenCompetitions.mockResolvedValue([
      { id: 32, name: 'Major Season 32' },
    ]);
    candidates.findEligiblePlayer.mockResolvedValue({ id: 7, name: 'Griff' });
    candidates.findPlayerMatches.mockResolvedValue([
      {
        id: 44,
        name: 'Final',
        playedAt: new Date('2026-12-01T18:00:00Z'),
        teamNames: ['Reavers', 'Gougers'],
      },
    ]);
    posts = mock<NominationPostsService>();
    posts.nominate.mockResolvedValue({
      outcome: 'created',
      nominationId: 5,
      channel: 'updated',
    });
    autocomplete = mock<NominateAutocompleteService>();
    const moduleRef = await Test.createTestingModule({
      providers: [
        NominateCommandService,
        NominationPlayerOptionService,
        OptionIdService,
        { provide: SlashCommandRegistryService, useValue: registry },
        { provide: NominationCandidatesService, useValue: candidates },
        { provide: NominationPostsService, useValue: posts },
        { provide: NominateAutocompleteService, useValue: autocomplete },
      ],
    }).compile();
    service = moduleRef.get(NominateCommandService);
  });

  it('registers /nominate for everyone, as acting for its invoker', () => {
    service.onModuleInit();

    const command = registry.register.mock.calls[0]?.[0];
    expect(command).toMatchObject({
      name: 'nominate',
      actsAsInvoker: true,
      deferEphemeral: true,
      deferredMessage: NOMINATE_DEFERRED_MESSAGE,
    });
    expect(command?.restrictedRole).toBeUndefined();
    expect(command?.options).toEqual([
      expect.objectContaining({
        name: 'player',
        required: true,
        autocomplete: true,
      }),
      expect.objectContaining({
        name: 'reason',
        type: ApplicationCommandOptionType.String,
        required: true,
        maxLength: 500,
      }),
      expect.objectContaining({
        name: 'match',
        required: false,
        autocomplete: true,
      }),
    ]);
  });

  it('hands autocompletion to its service', async () => {
    const choices = [{ name: 'Griff', value: '32:7' }];
    autocomplete.suggest.mockResolvedValue(choices);
    const interaction = mockDeep<AutocompleteInteraction>();

    await expect(
      service.buildCommand().autocomplete?.(interaction),
    ).resolves.toEqual(choices);
    expect(autocomplete.suggest).toHaveBeenCalledWith(interaction);
  });

  it('nominates in the name of whoever ran the command', async () => {
    await expect(
      service.buildCommand().execute(run({ reason: '  Three touchdowns ' })),
    ).resolves.toEqual(privately('Nominated Griff for Major Season 32.'));
    expect(candidates.findEligiblePlayer).toHaveBeenCalledWith(32, 7);
    expect(candidates.findPlayerMatches).not.toHaveBeenCalled();
    expect(posts.nominate).toHaveBeenCalledWith({
      competitionId: 32,
      playerId: 7,
      matchId: undefined,
      reason: 'Three touchdowns',
      nominatorDiscordUserId: '111',
      byBot: false,
    });
  });

  it('stores the match the nomination is about', async () => {
    await service.execute(run({ match: '44' }));

    expect(candidates.findPlayerMatches).toHaveBeenCalledWith(32, 7);
    expect(posts.nominate).toHaveBeenCalledWith(
      expect.objectContaining({ matchId: 44 }),
    );
  });

  it('says so when the nomination could not be posted', async () => {
    posts.nominate.mockResolvedValue({
      outcome: 'created',
      nominationId: 5,
      channel: 'failed',
    });

    await expect(service.execute(run())).resolves.toEqual(
      privately(
        `Nominated Griff for Major Season 32.\n${NOMINATION_POST_FAILED_NOTE}`,
      ),
    );
  });

  it('mentions no channel when none is configured', async () => {
    posts.nominate.mockResolvedValue({
      outcome: 'created',
      nominationId: 5,
      channel: 'not-configured',
    });

    await expect(service.execute(run())).resolves.toEqual(
      privately('Nominated Griff for Major Season 32.'),
    );
  });

  it.each<[string, Options, string]>([
    [
      'a player typed by hand',
      { player: 'Griff' },
      NOMINATE_PLAYER_NOT_PICKED_MESSAGE,
    ],
    ['a blank reason', { reason: ' \n ' }, NOMINATE_BLANK_REASON_MESSAGE],
    [
      'a competition that takes no nominations',
      { player: '33:7' },
      NOMINATE_CLOSED_MESSAGE,
    ],
    [
      'a match that was not offered',
      { match: '45' },
      NOMINATE_MATCH_NOT_OFFERED_MESSAGE,
    ],
    [
      'a match typed by hand',
      { match: 'Final' },
      NOMINATE_MATCH_NOT_OFFERED_MESSAGE,
    ],
  ])('refuses %s', async (_name, options, content) => {
    await expect(service.execute(run(options))).resolves.toEqual(
      privately(content),
    );
    expect(posts.nominate).not.toHaveBeenCalled();
  });

  it('refuses a player who is not eligible', async () => {
    candidates.findEligiblePlayer.mockResolvedValue(undefined);

    await expect(service.execute(run())).resolves.toEqual(
      privately(NOMINATE_NOT_ELIGIBLE_MESSAGE),
    );
    expect(posts.nominate).not.toHaveBeenCalled();
  });

  it('refuses when nominations closed while it was checking', async () => {
    posts.nominate.mockResolvedValue({ outcome: 'closed' });

    await expect(service.execute(run())).resolves.toEqual(
      privately(NOMINATE_CLOSED_MESSAGE),
    );
  });
});
