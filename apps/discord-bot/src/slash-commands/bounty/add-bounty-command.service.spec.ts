import type {
  CommandReplyOptions,
  MessagePhoto,
} from '@blood-bowl-tracker/discord-client';
import { BountiesService } from '@blood-bowl-tracker/game-data';
import type { PlayerDetail } from '@blood-bowl-tracker/game-data-queries';
import {
  BountiesQueriesService,
  PlayersQueriesService,
  TeamsQueriesService,
} from '@blood-bowl-tracker/game-data-queries';
import { EraEndDateService } from '@blood-bowl-tracker/game-rules';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import type {
  Attachment,
  ChatInputCommandInteraction,
  InteractionReplyOptions,
} from 'discord.js';
import { ApplicationCommandOptionType } from 'discord.js';
import { beforeEach, describe, expect, it } from 'vitest';
import type { DeepMockProxy, MockProxy } from 'vitest-mock-extended';
import { mock, mockDeep } from 'vitest-mock-extended';

import { BountyAnnouncementService } from '../../bounty-announcements/bounty-announcement.service';
import { DiscordBotConfigService } from '../../discord-bot-config.service';
import { BOUNTY_ADD_DEFERRED_MESSAGE } from '../../error-messages';
import { ClockService } from '../../shared/clock.service';
import { SlashCommandRegistryService } from '../slash-command-registry.service';
import { AddBountyCommandService } from './add-bounty-command.service';
import { BountyAutocompleteService } from './bounty-autocomplete.service';
import { BountyOptionIdService } from './bounty-option-id.service';
import { BountyPhotoService } from './bounty-photo.service';
import { BountyReplyService } from './bounty-reply.service';

const PLAYER = {
  id: 2,
  name: 'Grim',
  teamId: 10,
  eraId: 5,
  eraEndDate: null,
  status: 'active',
} as PlayerDetail;
const TEAM = {
  id: 4,
  name: 'Reavers',
  raceName: 'Orc',
  raceId: 1,
  coachName: 'C',
  coachId: 1,
};
const CONFIRMATION: CommandReplyOptions = {
  embeds: [{ title: 'Bounty added' }],
};
const PHOTO: MessagePhoto = { name: 'wanted.png', data: Buffer.from('png') };
const ERROR: InteractionReplyOptions = { content: 'error' };

function interaction(options: {
  player?: string;
  team?: string;
  amount?: number;
  reason?: string;
  photo?: Attachment | null;
}): DeepMockProxy<ChatInputCommandInteraction> {
  const strings = new Map<string, string | undefined>([
    ['player', options.player ?? '2'],
    ['paid-by-team', options.team ?? '4'],
    ['reason', options.reason ?? 'Killed our thrower'],
  ]);
  const mocked = mockDeep<ChatInputCommandInteraction>();
  mocked.options.getString.mockImplementation(
    (name: string) => strings.get(name) ?? null,
  );
  mocked.options.getInteger.mockImplementation((name: string) =>
    name === 'amount' ? (options.amount ?? 50000) : null,
  );
  mocked.options.getAttachment.mockReturnValue(options.photo ?? null);
  return mocked;
}

describe('AddBountyCommandService', () => {
  let service: AddBountyCommandService;
  let registry: MockProxy<SlashCommandRegistryService>;
  let players: MockProxy<PlayersQueriesService>;
  let teams: MockProxy<TeamsQueriesService>;
  let bountiesQueries: MockProxy<BountiesQueriesService>;
  let bounties: MockProxy<BountiesService>;
  let announcements: MockProxy<BountyAnnouncementService>;
  let reply: MockProxy<BountyReplyService>;
  let autocomplete: MockProxy<BountyAutocompleteService>;
  let photos: MockProxy<BountyPhotoService>;
  let config: MockProxy<DiscordBotConfigService>;
  let clock: MockProxy<ClockService>;

  let attachment: MockProxy<Attachment>;

  beforeEach(async () => {
    attachment = mock<Attachment>({
      name: 'grim.png',
      contentType: 'image/png',
    });
    registry = mock<SlashCommandRegistryService>();
    players = mock<PlayersQueriesService>();
    teams = mock<TeamsQueriesService>();
    bountiesQueries = mock<BountiesQueriesService>();
    bounties = mock<BountiesService>();
    announcements = mock<BountyAnnouncementService>();
    reply = mock<BountyReplyService>();
    autocomplete = mock<BountyAutocompleteService>();
    photos = mock<BountyPhotoService>();
    config = mock<DiscordBotConfigService>();
    clock = mock<ClockService>();
    clock.now.mockReturnValue(new Date('2023-06-12T10:00:00.000Z'));
    const moduleRef = await Test.createTestingModule({
      providers: [
        AddBountyCommandService,
        BountyOptionIdService,
        EraEndDateService,
        { provide: ClockService, useValue: clock },
        { provide: SlashCommandRegistryService, useValue: registry },
        { provide: PlayersQueriesService, useValue: players },
        { provide: TeamsQueriesService, useValue: teams },
        { provide: BountiesQueriesService, useValue: bountiesQueries },
        { provide: BountiesService, useValue: bounties },
        { provide: BountyAnnouncementService, useValue: announcements },
        { provide: BountyReplyService, useValue: reply },
        { provide: BountyAutocompleteService, useValue: autocomplete },
        { provide: BountyPhotoService, useValue: photos },
        { provide: DiscordBotConfigService, useValue: config },
      ],
    }).compile();
    service = moduleRef.get(AddBountyCommandService);
    players.findById.mockResolvedValue(PLAYER);
    teams.findById.mockResolvedValue(TEAM);
    bountiesQueries.findTeamEraId.mockResolvedValue(30);
    bounties.create.mockResolvedValue({
      amount: 50000,
      reason: 'Killed our thrower',
    } as never);
    reply.added.mockReturnValue(CONFIRMATION);
    announcements.refresh.mockResolvedValue('updated');
    reply.error.mockReturnValue(ERROR);
    bountiesQueries.findAnnouncementMessageId.mockResolvedValue('111');
    photos.download.mockResolvedValue({ photo: PHOTO });
    config.getBountiesDiscordChannelId.mockReturnValue('940');
  });

  it('registers /addbounty as an admin command with autocompleted player and team', () => {
    service.onModuleInit();

    const definition = defined(registry.register.mock.calls[0]?.[0]);
    expect(definition).toMatchObject({
      name: 'addbounty',
      restrictedRole: 'admin',
      options: [
        {
          name: 'player',
          type: ApplicationCommandOptionType.String,
          required: true,
          autocomplete: true,
        },
        {
          name: 'paid-by-team',
          type: ApplicationCommandOptionType.String,
          required: true,
          autocomplete: true,
        },
        {
          name: 'amount',
          type: ApplicationCommandOptionType.Integer,
          required: true,
          minValue: 1,
        },
        {
          name: 'reason',
          type: ApplicationCommandOptionType.String,
          required: true,
          maxLength: 1000,
        },
        {
          name: 'photo',
          type: ApplicationCommandOptionType.Attachment,
        },
      ],
    });
    expect(defined(definition.options?.[4])).not.toHaveProperty(
      'required',
      true,
    );
    expect(definition.deferEphemeral).toBe(true);
    expect(definition.deferredMessage).toBe(BOUNTY_ADD_DEFERRED_MESSAGE);
    expect(definition.retriggerDeferredMessage).toBeUndefined();
    expect(definition.postToChannelWhenReplyExpires).toBeUndefined();
  });

  it('routes autocomplete to the shared bounty autocomplete', async () => {
    const auto =
      mockDeep<
        Parameters<
          NonNullable<
            ReturnType<AddBountyCommandService['buildCommand']>['autocomplete']
          >
        >[0]
      >();
    autocomplete.resolve.mockResolvedValue([]);

    await service.buildCommand().autocomplete?.(auto);

    expect(autocomplete.resolve).toHaveBeenCalledWith(auto);
  });

  it('records the bounty against the paying team’s team era in the player’s era', async () => {
    await expect(
      service.execute(interaction({ reason: '  Killed our thrower  ' })),
    ).resolves.toBe(CONFIRMATION);

    expect(bountiesQueries.findTeamEraId).toHaveBeenCalledWith({
      teamId: 4,
      eraId: 5,
    });
    expect(bounties.create).toHaveBeenCalledWith({
      playerId: 2,
      payingTeamEraId: 30,
      amount: 50000,
      reason: 'Killed our thrower',
    });
    expect(announcements.refresh).toHaveBeenCalledWith(2, undefined);
    expect(reply.added).toHaveBeenCalledWith(
      {
        playerName: 'Grim',
        payingTeamName: 'Reavers',
        amount: 50000,
        reason: 'Killed our thrower',
      },
      'updated',
    );
  });

  it('passes a failed announcement on to the confirmation', async () => {
    announcements.refresh.mockResolvedValue('failed');

    await expect(service.execute(interaction({}))).resolves.toBe(CONFIRMATION);

    expect(reply.added).toHaveBeenCalledWith(expect.anything(), 'failed');
  });

  it.each(['temporarily_retired', null] as const)(
    'accepts a player whose status is %s',
    async (status) => {
      players.findById.mockResolvedValue({ ...PLAYER, status });

      await expect(service.execute(interaction({}))).resolves.toBe(
        CONFIRMATION,
      );
    },
  );

  describe('photo', () => {
    it('requires a photo for a player without an announcement', async () => {
      bountiesQueries.findAnnouncementMessageId.mockResolvedValue(undefined);

      await expect(service.execute(interaction({}))).resolves.toBe(ERROR);

      expect(bountiesQueries.findAnnouncementMessageId).toHaveBeenCalledWith(2);
      expect(reply.error).toHaveBeenCalledWith('photoRequired');
      expect(bounties.create).not.toHaveBeenCalled();
      expect(announcements.refresh).not.toHaveBeenCalled();
    });

    it('needs no photo when no bounties channel is configured', async () => {
      config.getBountiesDiscordChannelId.mockReturnValue(undefined);
      bountiesQueries.findAnnouncementMessageId.mockResolvedValue(undefined);

      await expect(service.execute(interaction({}))).resolves.toBe(
        CONFIRMATION,
      );

      expect(reply.error).not.toHaveBeenCalled();
      expect(bounties.create).toHaveBeenCalled();
      expect(announcements.refresh).toHaveBeenCalledWith(2, undefined);
    });

    it('puts the first bounty up with its photo', async () => {
      bountiesQueries.findAnnouncementMessageId.mockResolvedValue(undefined);

      await expect(
        service.execute(interaction({ photo: attachment })),
      ).resolves.toBe(CONFIRMATION);

      expect(photos.download).toHaveBeenCalledWith(attachment);
      expect(bounties.create).toHaveBeenCalled();
      expect(announcements.refresh).toHaveBeenCalledWith(2, PHOTO);
      expect(photos.download.mock.invocationCallOrder[0]).toBeLessThan(
        defined(bounties.create.mock.invocationCallOrder[0]),
      );
    });

    it('needs no photo for a player who is already announced', async () => {
      await expect(service.execute(interaction({}))).resolves.toBe(
        CONFIRMATION,
      );

      expect(photos.download).not.toHaveBeenCalled();
      expect(announcements.refresh).toHaveBeenCalledWith(2, undefined);
    });

    it('replaces an announced player’s photo with a new one', async () => {
      await service.execute(interaction({ photo: attachment }));

      expect(announcements.refresh).toHaveBeenCalledWith(2, PHOTO);
    });

    it.each(['photoNotImage', 'photoDownloadFailed'] as const)(
      'refuses an unusable photo (%s), storing nothing',
      async (kind) => {
        photos.download.mockResolvedValue({ error: kind });

        await expect(
          service.execute(interaction({ photo: attachment })),
        ).resolves.toBe(ERROR);

        expect(reply.error).toHaveBeenCalledWith(kind);
        expect(bounties.create).not.toHaveBeenCalled();
        expect(announcements.refresh).not.toHaveBeenCalled();
      },
    );

    it('checks the player before the photo', async () => {
      players.findById.mockResolvedValue(undefined);

      await service.execute(interaction({ photo: attachment }));

      expect(reply.error).toHaveBeenCalledWith('playerNotFound');
      expect(photos.download).not.toHaveBeenCalled();
    });
  });

  describe('refusals, which change nothing', () => {
    async function expectRefused(
      kind: string,
      invocation = interaction({}),
    ): Promise<void> {
      await expect(service.execute(invocation)).resolves.toBe(ERROR);
      expect(reply.error).toHaveBeenCalledWith(kind);
      expect(bounties.create).not.toHaveBeenCalled();
      expect(announcements.refresh).not.toHaveBeenCalled();
    }

    it('refuses a blank reason', async () => {
      await expectRefused('blankReason', interaction({ reason: '   ' }));
    });

    it('refuses a typed player name that is not a picked id', async () => {
      await expectRefused('playerNotFound', interaction({ player: 'Grim' }));
      expect(players.findById).not.toHaveBeenCalled();
    });

    it('refuses an unknown player', async () => {
      players.findById.mockResolvedValue(undefined);
      await expectRefused('playerNotFound');
    });

    it.each(['dead', 'retired'] as const)(
      'refuses a %s player',
      async (status) => {
        players.findById.mockResolvedValue({ ...PLAYER, status });
        await expectRefused('playerGone');
      },
    );

    it('refuses a player whose era ended before today', async () => {
      players.findById.mockResolvedValue({
        ...PLAYER,
        eraEndDate: '2023-06-11',
      });
      await expectRefused('eraEnded');
    });

    it('accepts a player on the last day of their era', async () => {
      players.findById.mockResolvedValue({
        ...PLAYER,
        eraEndDate: '2023-06-12',
      });
      await service.execute(interaction({}));
      expect(bounties.create).toHaveBeenCalled();
    });

    it('accepts a player whose era has an end date still ahead', async () => {
      players.findById.mockResolvedValue({
        ...PLAYER,
        eraEndDate: '2023-12-31',
      });
      await service.execute(interaction({}));
      expect(bounties.create).toHaveBeenCalled();
    });

    it('refuses a typed team name', async () => {
      await expectRefused('teamNotFound', interaction({ team: 'Reavers' }));
    });

    it('refuses an unknown team', async () => {
      teams.findById.mockResolvedValue(undefined);
      await expectRefused('teamNotFound');
    });

    it('refuses a bounty paid by the player’s own team', async () => {
      teams.findById.mockResolvedValue({ ...TEAM, id: 10 });
      await expectRefused('sameTeam');
    });

    it('refuses a paying team with no team era in the player’s era', async () => {
      bountiesQueries.findTeamEraId.mockResolvedValue(undefined);
      await expectRefused('noTeamEra');
    });
  });
});
