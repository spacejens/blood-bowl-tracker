import type { MessagePhoto } from '@blood-bowl-tracker/discord-client';
import { ChannelMessageService } from '@blood-bowl-tracker/discord-client';
import { BountiesService } from '@blood-bowl-tracker/game-data';
import type {
  ActivePlayerBounty,
  PlayerDetail,
} from '@blood-bowl-tracker/game-data-queries';
import {
  BountiesQueriesService,
  PlayersQueriesService,
} from '@blood-bowl-tracker/game-data-queries';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import type { RESTPostAPIChannelMessageJSONBody } from 'discord.js';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { DiscordBotConfigService } from '../discord-bot-config.service';
import { PlayerTpLinkEligibilityService } from '../tp-links/player-tp-link-eligibility.service';
import { TpLinksService } from '../tp-links/tp-links.service';
import { makeTpLinks } from '../tp-links/tp-links-mock.test-helpers';
import { BountyAnnouncementService } from './bounty-announcement.service';
import { BountyAnnouncementMessageService } from './bounty-announcement-message.service';

const PLAYER = { id: 2, name: 'Grim', teamName: 'Reavers' } as PlayerDetail;
const ACTIVE: ActivePlayerBounty[] = [
  {
    id: 7,
    amount: 50000,
    reason: 'Killed our thrower',
    payingTeamId: 4,
    payingTeamName: 'Reavers',
  },
];
const BODY: RESTPostAPIChannelMessageJSONBody = { content: 'built' };
const TITLE = 'Wanted: Grim (Reavers)';
const PHOTO: MessagePhoto = { name: 'wanted.png', data: Buffer.from('png') };
const OLD_PHOTO: MessagePhoto = {
  name: 'wanted.jpg',
  data: Buffer.from('jpg'),
};

const flush = () => new Promise((resolve) => setImmediate(resolve));

describe('BountyAnnouncementService', () => {
  let service: BountyAnnouncementService;
  let config: MockProxy<DiscordBotConfigService>;
  let bountiesQueries: MockProxy<BountiesQueriesService>;
  let bounties: MockProxy<BountiesService>;
  let players: MockProxy<PlayersQueriesService>;
  let channelMessages: MockProxy<ChannelMessageService>;
  let message: MockProxy<BountyAnnouncementMessageService>;
  let errorLog: MockProxy<ErrorLogService>;
  let tpLinks: MockProxy<TpLinksService>;

  beforeEach(async () => {
    config = mock<DiscordBotConfigService>();
    bountiesQueries = mock<BountiesQueriesService>();
    bounties = mock<BountiesService>();
    players = mock<PlayersQueriesService>();
    channelMessages = mock<ChannelMessageService>();
    message = mock<BountyAnnouncementMessageService>();
    errorLog = mock<ErrorLogService>();
    tpLinks = makeTpLinks();
    const moduleRef = await Test.createTestingModule({
      providers: [
        BountyAnnouncementService,
        { provide: DiscordBotConfigService, useValue: config },
        { provide: BountiesQueriesService, useValue: bountiesQueries },
        { provide: BountiesService, useValue: bounties },
        { provide: PlayersQueriesService, useValue: players },
        { provide: ChannelMessageService, useValue: channelMessages },
        { provide: BountyAnnouncementMessageService, useValue: message },
        { provide: ErrorLogService, useValue: errorLog },
        { provide: TpLinksService, useValue: tpLinks },
        PlayerTpLinkEligibilityService,
      ],
    }).compile();
    service = moduleRef.get(BountyAnnouncementService);
    config.getBountiesDiscordChannelId.mockReturnValue('900');
    bountiesQueries.findActiveByPlayer.mockResolvedValue(ACTIVE);
    bountiesQueries.findAnnouncementMessageId.mockResolvedValue(undefined);
    players.findById.mockResolvedValue(PLAYER);
    message.build.mockResolvedValue(BODY);
    message.postTitle.mockReturnValue(TITLE);
    channelMessages.postMessage.mockResolvedValue('222');
    channelMessages.deleteMessage.mockResolvedValue(undefined);
    channelMessages.readPhoto.mockResolvedValue(undefined);
  });

  it("passes the TP link of the player's team era to the message", async () => {
    players.findById.mockResolvedValue({ ...PLAYER, teamEraId: 30 });
    tpLinks.teamEraLinks.mockResolvedValue(
      new Map([[30, ['https://tp.example/roster/r']]]),
    );

    await expect(service.refresh(2)).resolves.toBe('updated');

    expect(tpLinks.teamEraLinks).toHaveBeenCalledWith([30]);
    expect(message.build).toHaveBeenCalledWith(
      expect.objectContaining({ tpUrls: ['https://tp.example/roster/r'] }),
    );
  });

  it('passes every TP link of a team era with several rosters', async () => {
    players.findById.mockResolvedValue({ ...PLAYER, teamEraId: 30 });
    tpLinks.teamEraLinks.mockResolvedValue(
      new Map([
        [30, ['https://tp.example/roster/a', 'https://tp.example/roster/b']],
      ]),
    );

    await service.refresh(2);

    expect(message.build).toHaveBeenCalledWith(
      expect.objectContaining({
        tpUrls: ['https://tp.example/roster/a', 'https://tp.example/roster/b'],
      }),
    );
  });

  it.each(['retired', 'dead'] as const)(
    'looks up no TP link for a %s player',
    async (status) => {
      players.findById.mockResolvedValue({ ...PLAYER, status });

      await service.refresh(2);

      expect(tpLinks.teamEraLinks).not.toHaveBeenCalled();
      expect(message.build).toHaveBeenCalledWith(
        expect.objectContaining({ tpUrls: undefined }),
      );
    },
  );

  it.each(['active', 'temporarily_retired', null] as const)(
    'still links a %s player',
    async (status) => {
      players.findById.mockResolvedValue({ ...PLAYER, status });

      await service.refresh(2);

      expect(tpLinks.teamEraLinks).toHaveBeenCalled();
    },
  );

  it('looks up no TP link when the player has no active bounties', async () => {
    bountiesQueries.findActiveByPlayer.mockResolvedValue([]);

    await service.refresh(2);

    expect(tpLinks.teamEraLinks).not.toHaveBeenCalled();
  });

  it('does nothing when no bounties channel is configured', async () => {
    config.getBountiesDiscordChannelId.mockReturnValue(undefined);

    await expect(service.refresh(2)).resolves.toBe('not-configured');

    expect(bountiesQueries.findActiveByPlayer).not.toHaveBeenCalled();
    expect(bountiesQueries.findAnnouncementMessageId).not.toHaveBeenCalled();
    expect(players.findById).not.toHaveBeenCalled();
    expect(channelMessages.deleteMessage).not.toHaveBeenCalled();
    expect(channelMessages.postMessage).not.toHaveBeenCalled();
    expect(bounties.clearAnnouncementMessageId).not.toHaveBeenCalled();
    expect(bounties.setAnnouncementMessageId).not.toHaveBeenCalled();
  });

  it('posts the first announcement and stores its id', async () => {
    await expect(service.refresh(2)).resolves.toBe('updated');

    expect(bountiesQueries.findActiveByPlayer).toHaveBeenCalledWith(2);
    expect(players.findById).toHaveBeenCalledWith(2);
    expect(message.build).toHaveBeenCalledWith({
      player: PLAYER,
      bounties: ACTIVE,
    });
    expect(channelMessages.postMessage).toHaveBeenCalledWith('900', BODY, {
      photo: undefined,
      title: TITLE,
    });
    expect(bounties.setAnnouncementMessageId).toHaveBeenCalledWith(2, '222');
    expect(channelMessages.deleteMessage).not.toHaveBeenCalled();
    expect(bounties.clearAnnouncementMessageId).not.toHaveBeenCalled();
  });

  it('replaces an existing announcement: delete, forget, post, store', async () => {
    bountiesQueries.findAnnouncementMessageId.mockResolvedValue('111');

    await expect(service.refresh(2)).resolves.toBe('updated');

    expect(channelMessages.deleteMessage).toHaveBeenCalledWith('900', '111');
    expect(bounties.clearAnnouncementMessageId).toHaveBeenCalledWith(2, '111');
    expect(channelMessages.postMessage).toHaveBeenCalledWith('900', BODY, {
      photo: undefined,
      title: TITLE,
    });
    expect(bounties.setAnnouncementMessageId).toHaveBeenCalledWith(2, '222');
    const order = [
      channelMessages.deleteMessage,
      bounties.clearAnnouncementMessageId,
      channelMessages.postMessage,
      bounties.setAnnouncementMessageId,
    ].map((fn) => defined(fn.mock.invocationCallOrder[0]));
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it('takes the announcement down when the last bounty is gone', async () => {
    bountiesQueries.findAnnouncementMessageId.mockResolvedValue('111');
    bountiesQueries.findActiveByPlayer.mockResolvedValue([]);

    await expect(service.refresh(2)).resolves.toBe('updated');

    expect(channelMessages.deleteMessage).toHaveBeenCalledWith('900', '111');
    expect(bounties.clearAnnouncementMessageId).toHaveBeenCalledWith(2, '111');
    expect(players.findById).not.toHaveBeenCalled();
    expect(channelMessages.postMessage).not.toHaveBeenCalled();
    expect(bounties.setAnnouncementMessageId).not.toHaveBeenCalled();
  });

  it('changes nothing for a player with no bounties and no announcement', async () => {
    bountiesQueries.findActiveByPlayer.mockResolvedValue([]);

    await expect(service.refresh(2)).resolves.toBe('updated');

    expect(channelMessages.deleteMessage).not.toHaveBeenCalled();
    expect(channelMessages.postMessage).not.toHaveBeenCalled();
  });

  it('reports and logs a failed delete, posting nothing', async () => {
    const error = new Error('Missing Permissions');
    bountiesQueries.findAnnouncementMessageId.mockResolvedValue('111');
    channelMessages.deleteMessage.mockRejectedValue(error);

    await expect(service.refresh(2)).resolves.toBe('failed');

    expect(errorLog.logError).toHaveBeenCalledWith(
      expect.anything(),
      'Failed to refresh the bounty announcement of player 2 in channel 900 (previous message 111)',
      error,
    );
    expect(bounties.clearAnnouncementMessageId).not.toHaveBeenCalled();
    expect(channelMessages.postMessage).not.toHaveBeenCalled();
  });

  it('reports and logs a failure to forget the deleted message, posting nothing', async () => {
    const error = new Error('connection lost');
    bountiesQueries.findAnnouncementMessageId.mockResolvedValue('111');
    bounties.clearAnnouncementMessageId.mockRejectedValue(error);

    await expect(service.refresh(2)).resolves.toBe('failed');

    expect(channelMessages.deleteMessage).toHaveBeenCalledWith('900', '111');
    expect(errorLog.logError).toHaveBeenCalledWith(
      expect.anything(),
      'Failed to refresh the bounty announcement of player 2 in channel 900 (previous message 111)',
      error,
    );
    expect(channelMessages.postMessage).not.toHaveBeenCalled();
    expect(bounties.setAnnouncementMessageId).not.toHaveBeenCalled();
  });

  it('reports and logs a failed post, storing no id', async () => {
    const error = new Error('Missing Access');
    channelMessages.postMessage.mockRejectedValue(error);

    await expect(service.refresh(2)).resolves.toBe('failed');

    expect(errorLog.logError).toHaveBeenCalledWith(
      expect.anything(),
      'Failed to refresh the bounty announcement of player 2 in channel 900',
      error,
    );
    expect(bounties.setAnnouncementMessageId).not.toHaveBeenCalled();
  });

  it('deletes the new message when its id cannot be stored, so it is not orphaned', async () => {
    const error = new Error('connection lost');
    bountiesQueries.findAnnouncementMessageId.mockResolvedValue('111');
    bounties.setAnnouncementMessageId.mockRejectedValue(error);

    await expect(service.refresh(2)).resolves.toBe('failed');

    expect(channelMessages.deleteMessage).toHaveBeenNthCalledWith(
      2,
      '900',
      '222',
    );
    expect(errorLog.logError).toHaveBeenCalledTimes(1);
    expect(errorLog.logError).toHaveBeenCalledWith(
      expect.anything(),
      'Failed to refresh the bounty announcement of player 2 in channel 900 (previous message 111, posted message 222)',
      error,
    );
  });

  it('logs both failures when the unstored new message cannot be deleted either', async () => {
    const storeError = new Error('connection lost');
    const cleanupError = new Error('Missing Permissions');
    bounties.setAnnouncementMessageId.mockRejectedValue(storeError);
    channelMessages.deleteMessage.mockRejectedValue(cleanupError);

    await expect(service.refresh(2)).resolves.toBe('failed');

    expect(channelMessages.deleteMessage).toHaveBeenCalledWith('900', '222');
    expect(errorLog.logError).toHaveBeenCalledWith(
      expect.anything(),
      'Failed to delete bounty announcement message 222 in channel 900 of player 2, whose id could not be stored; it stays posted until deleted by hand',
      cleanupError,
    );
    expect(errorLog.logError).toHaveBeenCalledWith(
      expect.anything(),
      'Failed to refresh the bounty announcement of player 2 in channel 900 (posted message 222)',
      storeError,
    );
  });

  it('leaves the announcement alone when the player cannot be found', async () => {
    bountiesQueries.findAnnouncementMessageId.mockResolvedValue('111');
    players.findById.mockResolvedValue(undefined);

    await expect(service.refresh(2)).resolves.toBe('failed');

    expect(errorLog.logError).toHaveBeenCalledWith(
      expect.anything(),
      'Failed to refresh the bounty announcement of player 2 in channel 900 (previous message 111)',
      new Error('No player has id 2'),
    );
    expect(channelMessages.deleteMessage).not.toHaveBeenCalled();
    expect(bounties.clearAnnouncementMessageId).not.toHaveBeenCalled();
    expect(channelMessages.postMessage).not.toHaveBeenCalled();
  });

  it('runs refreshes of one player one at a time', async () => {
    let release: () => void = () => undefined;
    channelMessages.postMessage.mockReturnValueOnce(
      new Promise<string>((resolve) => {
        release = () => {
          resolve('222');
        };
      }),
    );

    const first = service.refresh(2);
    const second = service.refresh(2);
    await flush();

    expect(bountiesQueries.findActiveByPlayer).toHaveBeenCalledTimes(1);

    release();
    await expect(first).resolves.toBe('updated');
    await expect(second).resolves.toBe('updated');
    expect(bountiesQueries.findActiveByPlayer).toHaveBeenCalledTimes(2);
  });

  it('runs the next refresh of a player after one that failed', async () => {
    channelMessages.postMessage.mockRejectedValueOnce(new Error('down'));

    const first = service.refresh(2);
    const second = service.refresh(2);

    await expect(first).resolves.toBe('failed');
    await expect(second).resolves.toBe('updated');
  });

  it('does not hold up refreshes of other players', async () => {
    channelMessages.postMessage.mockReturnValueOnce(
      new Promise(() => undefined),
    );

    void service.refresh(2);
    await flush();

    await expect(service.refresh(3)).resolves.toBe('updated');
    expect(bountiesQueries.findActiveByPlayer).toHaveBeenCalledWith(3);
  });

  describe('photos', () => {
    it('posts the first announcement with the photo it is given', async () => {
      await expect(service.refresh(2, PHOTO)).resolves.toBe('updated');

      expect(message.build).toHaveBeenCalledWith({
        player: PLAYER,
        bounties: ACTIVE,
        photoName: 'wanted.png',
      });
      expect(channelMessages.postMessage).toHaveBeenCalledWith('900', BODY, {
        photo: PHOTO,
        title: TITLE,
      });
      expect(channelMessages.readPhoto).not.toHaveBeenCalled();
    });

    it('uses a new photo instead of the old announcement’s', async () => {
      bountiesQueries.findAnnouncementMessageId.mockResolvedValue('111');

      await service.refresh(2, PHOTO);

      expect(channelMessages.readPhoto).not.toHaveBeenCalled();
      expect(channelMessages.postMessage).toHaveBeenCalledWith('900', BODY, {
        photo: PHOTO,
        title: TITLE,
      });
    });

    it('carries the old announcement’s photo over, read before it is deleted', async () => {
      bountiesQueries.findAnnouncementMessageId.mockResolvedValue('111');
      channelMessages.readPhoto.mockResolvedValue(OLD_PHOTO);

      await expect(service.refresh(2)).resolves.toBe('updated');

      expect(channelMessages.readPhoto).toHaveBeenCalledWith('900', '111');
      expect(message.build).toHaveBeenCalledWith({
        player: PLAYER,
        bounties: ACTIVE,
        photoName: 'wanted.jpg',
      });
      expect(channelMessages.postMessage).toHaveBeenCalledWith('900', BODY, {
        photo: OLD_PHOTO,
        title: TITLE,
      });
      expect(
        channelMessages.readPhoto.mock.invocationCallOrder[0],
      ).toBeLessThan(
        defined(channelMessages.deleteMessage.mock.invocationCallOrder[0]),
      );
    });

    it('posts without a photo when the old message is gone or has none', async () => {
      bountiesQueries.findAnnouncementMessageId.mockResolvedValue('111');
      channelMessages.readPhoto.mockResolvedValue(undefined);

      await expect(service.refresh(2)).resolves.toBe('updated');

      expect(message.build).toHaveBeenCalledWith({
        player: PLAYER,
        bounties: ACTIVE,
        photoName: undefined,
      });
      expect(channelMessages.postMessage).toHaveBeenCalledWith('900', BODY, {
        photo: undefined,
        title: TITLE,
      });
    });

    it('fails without deleting anything when the old photo cannot be read', async () => {
      const error = new Error('Missing Access');
      bountiesQueries.findAnnouncementMessageId.mockResolvedValue('111');
      channelMessages.readPhoto.mockRejectedValue(error);

      await expect(service.refresh(2)).resolves.toBe('failed');

      expect(errorLog.logError).toHaveBeenCalledWith(
        expect.anything(),
        'Failed to refresh the bounty announcement of player 2 in channel 900 (previous message 111)',
        error,
      );
      expect(channelMessages.deleteMessage).not.toHaveBeenCalled();
      expect(bounties.clearAnnouncementMessageId).not.toHaveBeenCalled();
      expect(channelMessages.postMessage).not.toHaveBeenCalled();
    });

    it('reads no photo when the last bounty is gone', async () => {
      bountiesQueries.findAnnouncementMessageId.mockResolvedValue('111');
      bountiesQueries.findActiveByPlayer.mockResolvedValue([]);

      await expect(service.refresh(2)).resolves.toBe('updated');

      expect(channelMessages.readPhoto).not.toHaveBeenCalled();
      expect(channelMessages.deleteMessage).toHaveBeenCalledWith('900', '111');
      expect(channelMessages.postMessage).not.toHaveBeenCalled();
    });

    it('reads no photo for a player who cannot be found', async () => {
      bountiesQueries.findAnnouncementMessageId.mockResolvedValue('111');
      players.findById.mockResolvedValue(undefined);

      await expect(service.refresh(2)).resolves.toBe('failed');

      expect(channelMessages.readPhoto).not.toHaveBeenCalled();
    });
  });
});
