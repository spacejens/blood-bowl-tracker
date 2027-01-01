import {
  DiscordClientService,
  MemberRoleAccessService,
} from '@blood-bowl-tracker/discord-client';
import {
  NominationVotesService,
  NominationVoteTallyService,
} from '@blood-bowl-tracker/game-data';
import { Test } from '@nestjs/testing';
import type {
  ButtonInteraction,
  InteractionReplyOptions,
  StringSelectMenuInteraction,
} from 'discord.js';
import { MessageFlags } from 'discord.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock, mockDeep } from 'vitest-mock-extended';

import { PLAYER_BUTTON_CUSTOM_ID_PREFIX } from '../deepdive/button-custom-ids';
import { DiscordBotConfigService } from '../discord-bot-config.service';
import { EntityOptionDescriptionsService } from '../entity-option-descriptions.service';
import {
  VOTE_CLOSED_MESSAGE,
  VOTE_NO_CANDIDATES_MESSAGE,
  VOTE_NOT_ALLOWED_MESSAGE,
  VOTE_NOT_CANDIDATE_MESSAGE,
  VOTE_NOT_STARTED_MESSAGE,
} from '../error-messages';
import { ClockService } from '../shared/clock.service';
import { OptionIdService } from '../slash-commands/option-id.service';
import { NominationTextService } from './nomination-text.service';
import { NominationVoteHandlerService } from './nomination-vote-handler.service';
import { NominationVoteIdsService } from './nomination-vote-ids.service';
import { NominationVotePickerService } from './nomination-vote-picker.service';

const NOW = new Date('2026-12-28T12:00:00Z');
const END = new Date('2026-12-29T12:00:00Z');
const round = { competitionId: 32, round: 'voting' } as const;
const picker: InteractionReplyOptions = { content: 'picker' };

function click(customId = 'nomination-vote:open:32:voting') {
  const interaction = mockDeep<ButtonInteraction>();
  interaction.customId = customId;
  interaction.user.id = '111';
  return interaction;
}

function pick(value = '7', customId = 'nomination-vote:pick:32:voting:1') {
  const interaction = mockDeep<StringSelectMenuInteraction>();
  interaction.customId = customId;
  interaction.user.id = '111';
  interaction.values = [value];
  return interaction;
}

describe('NominationVoteHandlerService', () => {
  let service: NominationVoteHandlerService;
  let discordClient: MockProxy<DiscordClientService>;
  let config: MockProxy<DiscordBotConfigService>;
  let roles: MockProxy<MemberRoleAccessService>;
  let votes: MockProxy<NominationVotesService>;
  let tally: MockProxy<NominationVoteTallyService>;
  let pickers: MockProxy<NominationVotePickerService>;
  let descriptions: MockProxy<EntityOptionDescriptionsService>;

  beforeEach(async () => {
    discordClient = mock<DiscordClientService>();
    config = mock<DiscordBotConfigService>();
    config.getNominationVoterDiscordRoleId.mockReturnValue(undefined);
    roles = mock<MemberRoleAccessService>();
    votes = mock<NominationVotesService>();
    votes.roundState.mockResolvedValue({ state: 'running', endsAt: END });
    votes.currentVote.mockResolvedValue(8);
    votes.cast.mockResolvedValue({
      outcome: 'recorded',
      playerName: 'Griff*',
      endsAt: END,
    });
    tally = mock<NominationVoteTallyService>();
    tally.candidates.mockResolvedValue([{ playerId: 7, playerName: 'Griff' }]);
    pickers = mock<NominationVotePickerService>();
    pickers.build.mockReturnValue(picker);
    descriptions = mock<EntityOptionDescriptionsService>();
    descriptions.linesFor.mockResolvedValue(
      new Map([
        [
          PLAYER_BUTTON_CUSTOM_ID_PREFIX,
          new Map([['7', 'Blitzer, Reikland Reavers, BB2020, Roze-El']]),
        ],
      ]),
    );
    const clock = mock<ClockService>();
    clock.now.mockReturnValue(NOW);
    const moduleRef = await Test.createTestingModule({
      providers: [
        NominationVoteHandlerService,
        NominationVoteIdsService,
        NominationTextService,
        OptionIdService,
        { provide: DiscordClientService, useValue: discordClient },
        { provide: DiscordBotConfigService, useValue: config },
        { provide: MemberRoleAccessService, useValue: roles },
        { provide: NominationVotesService, useValue: votes },
        { provide: NominationVoteTallyService, useValue: tally },
        { provide: NominationVotePickerService, useValue: pickers },
        { provide: EntityOptionDescriptionsService, useValue: descriptions },
        { provide: ClockService, useValue: clock },
      ],
    }).compile();
    service = moduleRef.get(NominationVoteHandlerService);
  });

  it('registers every voting component as private', () => {
    service.onModuleInit();

    expect(
      discordClient.registerButtonHandler.mock.calls.map(([p, , o]) => [p, o]),
    ).toEqual([
      ['nomination-vote:open:', { isPrivate: true, acknowledgesItself: true }],
      ['nomination-vote:page:', { isPrivate: true, acknowledgesItself: true }],
    ]);
    expect(
      discordClient.registerSelectMenuHandler.mock.calls.map(([p, , o]) => [
        p,
        o,
      ]),
    ).toEqual([
      ['nomination-vote:pick:', { isPrivate: true, acknowledgesItself: true }],
    ]);
  });

  it('opens the picker, acknowledging the click first', async () => {
    const interaction = click();
    const deferReply = vi.fn();
    Object.assign(interaction, { deferReply });

    await expect(service.open(interaction)).resolves.toBe(picker);

    expect(deferReply).toHaveBeenCalledWith({ flags: MessageFlags.Ephemeral });
    expect(deferReply).toHaveBeenCalledBefore(votes.roundState);
    expect(votes.roundState).toHaveBeenCalledWith(round, NOW);
    expect(votes.currentVote).toHaveBeenCalledWith(round, '111');
    expect(pickers.build).toHaveBeenCalledWith({
      round,
      endsAt: END,
      candidates: [
        {
          playerId: 7,
          playerName: 'Griff',
          description: 'Blitzer, Reikland Reavers, BB2020, Roze-El',
        },
      ],
      chosenPlayerId: 8,
      page: 1,
    });
    // The click is already deferred, so the lookup gets the standard timeout.
    expect(descriptions.linesFor).toHaveBeenCalledWith(
      [{ customIdPrefix: PLAYER_BUTTON_CUSTOM_ID_PREFIX, entityId: '7' }],
      2000,
    );
  });

  it('turns the page', async () => {
    await service.turnPage(click('nomination-vote:page:32:voting:3'));

    expect(pickers.build).toHaveBeenCalledWith(
      expect.objectContaining({ page: 3 }),
    );
  });

  it('records a vote', async () => {
    const reply = await service.pick(pick());

    expect(votes.cast).toHaveBeenCalledWith(
      { ...round, playerId: 7, voterDiscordUserId: '111' },
      NOW,
    );
    expect(reply).toHaveProperty(
      'content',
      expect.stringMatching(
        /^Your vote for \*\*Griff\\\*\*\* is in\. You can change it until <t:/v,
      ),
    );
    expect(reply).toHaveProperty('allowedMentions', { parse: [] });
  });

  it('acknowledges a choice before casting it', async () => {
    const interaction = pick();
    const deferReply = vi.fn();
    Object.assign(interaction, { deferReply });

    await service.pick(interaction);

    expect(deferReply).toHaveBeenCalledWith({ flags: MessageFlags.Ephemeral });
    expect(deferReply).toHaveBeenCalledBefore(votes.cast);
  });

  it.each([
    ['not_started', VOTE_NOT_STARTED_MESSAGE],
    ['closed', VOTE_CLOSED_MESSAGE],
    ['not_candidate', VOTE_NOT_CANDIDATE_MESSAGE],
  ] as const)('answers a vote that is %s', async (outcome, message) => {
    votes.cast.mockResolvedValue({ outcome });

    await expect(service.pick(pick())).resolves.toBe(message);
  });

  it.each([
    ['not_started', VOTE_NOT_STARTED_MESSAGE],
    ['closed', VOTE_CLOSED_MESSAGE],
  ] as const)('opens no picker for a round %s', async (state, message) => {
    votes.roundState.mockResolvedValue({ state });

    await expect(service.open(click())).resolves.toBe(message);
    expect(pickers.build).not.toHaveBeenCalled();
  });

  it('opens no picker without candidates', async () => {
    tally.candidates.mockResolvedValue([]);

    await expect(service.open(click())).resolves.toBe(
      VOTE_NO_CANDIDATES_MESSAGE,
    );
  });

  it.each(['open', 'turnPage'] as const)(
    'reads nothing from an unknown id (%s)',
    async (method) => {
      await expect(service[method](click('nonsense'))).resolves.toBe(
        VOTE_CLOSED_MESSAGE,
      );
    },
  );

  it('does not vote for a value that is no player', async () => {
    await expect(service.pick(pick('Griff'))).resolves.toBe(
      VOTE_NOT_CANDIDATE_MESSAGE,
    );
    expect(votes.cast).not.toHaveBeenCalled();
  });

  it('does not vote from an unknown id', async () => {
    await expect(service.pick(pick('7', 'nonsense'))).resolves.toBe(
      VOTE_CLOSED_MESSAGE,
    );
    expect(votes.cast).not.toHaveBeenCalled();
  });

  it('does not vote without a chosen value', async () => {
    const interaction = pick();
    interaction.values = [];

    await expect(service.pick(interaction)).resolves.toBe(
      VOTE_NOT_CANDIDATE_MESSAGE,
    );
    expect(votes.cast).not.toHaveBeenCalled();
  });

  it('offers a candidate without a second line all the same', async () => {
    tally.candidates.mockResolvedValue([{ playerId: 9, playerName: 'Zara' }]);

    await service.open(click());

    expect(pickers.build).toHaveBeenCalledWith(
      expect.objectContaining({
        candidates: [
          { playerId: 9, playerName: 'Zara', description: undefined },
        ],
      }),
    );
  });

  it('offers the candidates when no second lines could be read', async () => {
    descriptions.linesFor.mockResolvedValue(new Map());

    await service.open(click());

    expect(pickers.build).toHaveBeenCalledWith(
      expect.objectContaining({
        candidates: [
          { playerId: 7, playerName: 'Griff', description: undefined },
        ],
      }),
    );
  });

  describe('with a voter role', () => {
    beforeEach(() => {
      config.getNominationVoterDiscordRoleId.mockReturnValue('500');
    });

    it('lets a member with the role vote', async () => {
      roles.hasRole.mockReturnValue(true);
      const interaction = pick();

      await service.pick(interaction);

      expect(roles.hasRole).toHaveBeenCalledWith(interaction.member, '500');
      expect(votes.cast).toHaveBeenCalledTimes(1);
    });

    it('refuses anyone else on every click', async () => {
      roles.hasRole.mockReturnValue(false);

      for (const reply of [
        await service.open(click()),
        await service.turnPage(click('nomination-vote:page:32:voting:2')),
        await service.pick(pick()),
      ]) {
        expect(reply).toBe(VOTE_NOT_ALLOWED_MESSAGE);
      }
      expect(votes.roundState).not.toHaveBeenCalled();
      expect(votes.cast).not.toHaveBeenCalled();
    });
  });

  it('checks no role when none is configured', async () => {
    await service.pick(pick());

    expect(roles.hasRole).not.toHaveBeenCalled();
    expect(votes.cast).toHaveBeenCalledTimes(1);
  });
});
