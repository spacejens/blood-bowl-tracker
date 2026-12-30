import { ChannelMessageService } from '@blood-bowl-tracker/discord-client';
import { NominationRecordsService } from '@blood-bowl-tracker/game-data';
import {
  NominationsQueriesService,
  PlayerContextNamesService,
  PlayerDeathService,
  PlayersQueriesService,
} from '@blood-bowl-tracker/game-data-queries';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Test } from '@nestjs/testing';
import type { RESTPostAPIChannelMessageJSONBody } from 'discord.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mock, type MockProxy } from 'vitest-mock-extended';

import { DatabaseTimeoutService } from '../database-timeout.service';
import {
  mockDatabaseTimeout,
  stubDatabaseTimeoutRejectionOnce,
} from '../database-timeout-mock.test-helpers';
import { griff } from '../deepdive/facts/player-deepdive.test-helpers';
import { DiscordBotConfigService } from '../discord-bot-config.service';
import { PlayerTpLinkEligibilityService } from '../tp-links/player-tp-link-eligibility.service';
import { TpLinksService } from '../tp-links/tp-links.service';
import { makeTpLinks } from '../tp-links/tp-links-mock.test-helpers';
import { GRIFF_CONTEXT, nominationDetail } from './nomination.test-helpers';
import { NominationMessageService } from './nomination-message.service';
import { NominationPostsService } from './nomination-posts.service';
import { NominationTextService } from './nomination-text.service';

const input = {
  competitionId: 32,
  playerId: 7,
  matchId: undefined,
  reason: 'Three touchdowns',
  nominatorDiscordUserId: '111',
  byBot: false,
};
const owner = { discordUserId: '111', isAdmin: false };
const body: RESTPostAPIChannelMessageJSONBody = { content: 'the post' };
const failure = new Error('Discord is down');

describe('NominationPostsService', () => {
  let config: MockProxy<DiscordBotConfigService>;
  let records: MockProxy<NominationRecordsService>;
  let nominations: MockProxy<NominationsQueriesService>;
  let playerContext: MockProxy<PlayerContextNamesService>;
  let channelMessages: MockProxy<ChannelMessageService>;
  let message: MockProxy<NominationMessageService>;
  let errorLog: MockProxy<ErrorLogService>;
  let players: MockProxy<PlayersQueriesService>;
  let playerDeath: MockProxy<PlayerDeathService>;
  let databaseTimeout: MockProxy<DatabaseTimeoutService>;
  let tpLinks: MockProxy<TpLinksService>;
  let service: NominationPostsService;

  beforeEach(async () => {
    config = mock<DiscordBotConfigService>();
    config.getNominationsDiscordChannelId.mockReturnValue('700');
    records = mock<NominationRecordsService>();
    records.create.mockResolvedValue({ outcome: 'created', nominationId: 5 });
    records.setChannelMessageId.mockResolvedValue(true);
    records.remove.mockResolvedValue({
      outcome: 'removed',
      channelMessageId: '900',
    });
    nominations = mock<NominationsQueriesService>();
    nominations.findById.mockResolvedValue(nominationDetail());
    playerContext = mock<PlayerContextNamesService>();
    playerContext.getPlayerContextNamesByIds.mockResolvedValue(
      new Map([[7, GRIFF_CONTEXT]]),
    );
    channelMessages = mock<ChannelMessageService>();
    channelMessages.postMessage.mockResolvedValue('900');
    channelMessages.deleteMessage.mockResolvedValue(undefined);
    message = mock<NominationMessageService>();
    message.build.mockReturnValue(body);
    errorLog = mock<ErrorLogService>();
    players = mock<PlayersQueriesService>();
    players.findById.mockResolvedValue({ ...griff, status: 'active' });
    playerDeath = mock<PlayerDeathService>();
    playerDeath.getKillerInfo.mockResolvedValue(undefined);
    databaseTimeout = mockDatabaseTimeout();
    tpLinks = makeTpLinks({
      teamEraLinks: new Map([[70, ['roster-url']]]),
      matchLink: 'match-url',
    });
    const moduleRef = await Test.createTestingModule({
      providers: [
        NominationPostsService,
        NominationTextService,
        { provide: DiscordBotConfigService, useValue: config },
        { provide: NominationRecordsService, useValue: records },
        { provide: NominationsQueriesService, useValue: nominations },
        { provide: PlayerContextNamesService, useValue: playerContext },
        { provide: ChannelMessageService, useValue: channelMessages },
        { provide: NominationMessageService, useValue: message },
        { provide: ErrorLogService, useValue: errorLog },
        // Pure and dependency-free (CLAUDE.md carve-out): passed real.
        PlayerTpLinkEligibilityService,
        { provide: PlayersQueriesService, useValue: players },
        { provide: PlayerDeathService, useValue: playerDeath },
        { provide: DatabaseTimeoutService, useValue: databaseTimeout },
        { provide: TpLinksService, useValue: tpLinks },
      ],
    }).compile();
    service = moduleRef.get(NominationPostsService);
  });

  describe('nominate', () => {
    it('stores the nomination, posts it and stores the post', async () => {
      await expect(service.nominate(input)).resolves.toEqual({
        outcome: 'created',
        nominationId: 5,
        channel: 'updated',
      });
      expect(records.create).toHaveBeenCalledWith(input);
      expect(message.build).toHaveBeenCalledWith(
        nominationDetail(),
        GRIFF_CONTEXT,
        { rosterUrls: ['roster-url'], matchUrl: undefined },
      );
      expect(channelMessages.postMessage).toHaveBeenCalledWith('700', body, {
        title: 'Griff (Major Season 32)',
      });
      expect(records.setChannelMessageId).toHaveBeenCalledWith(5, '900');
      expect(channelMessages.deleteMessage).not.toHaveBeenCalled();
    });

    it('posts nothing for a refused nomination', async () => {
      records.create.mockResolvedValue({ outcome: 'closed' });

      await expect(service.nominate(input)).resolves.toEqual({
        outcome: 'closed',
      });
      expect(channelMessages.postMessage).not.toHaveBeenCalled();
    });

    it('stores without posting when no channel is configured', async () => {
      config.getNominationsDiscordChannelId.mockReturnValue(undefined);

      await expect(service.nominate(input)).resolves.toEqual({
        outcome: 'created',
        nominationId: 5,
        channel: 'not-configured',
      });
      expect(channelMessages.postMessage).not.toHaveBeenCalled();
    });

    it('posts nothing when the nomination was removed at once', async () => {
      nominations.findById.mockResolvedValue(undefined);

      await expect(service.nominate(input)).resolves.toMatchObject({
        channel: 'updated',
      });
      expect(channelMessages.postMessage).not.toHaveBeenCalled();
    });

    it('keeps the nomination and logs when posting fails', async () => {
      channelMessages.postMessage.mockRejectedValue(failure);

      await expect(service.nominate(input)).resolves.toEqual({
        outcome: 'created',
        nominationId: 5,
        channel: 'failed',
      });
      expect(errorLog.logError).toHaveBeenCalledWith(
        service['logger'],
        'Failed to post nomination 5 in channel 700',
        failure,
      );
      expect(records.setChannelMessageId).not.toHaveBeenCalled();
    });

    it('deletes a post whose nomination was removed meanwhile', async () => {
      records.setChannelMessageId.mockResolvedValue(false);

      await expect(service.nominate(input)).resolves.toMatchObject({
        channel: 'updated',
      });
      expect(channelMessages.deleteMessage).toHaveBeenCalledWith('700', '900');
    });

    it('names a post of a removed nomination it could not delete', async () => {
      records.setChannelMessageId.mockResolvedValue(false);
      channelMessages.deleteMessage.mockRejectedValue(failure);

      await expect(service.nominate(input)).resolves.toMatchObject({
        channel: 'failed',
      });
      expect(errorLog.logError.mock.calls).toEqual([
        [
          service['logger'],
          'Failed to delete message 900 in channel 700 of nomination 5, which was removed while posting; it stays posted until deleted by hand',
          failure,
        ],
      ]);
    });

    it('deletes a post whose id cannot be stored', async () => {
      records.setChannelMessageId.mockRejectedValue(failure);

      await expect(service.nominate(input)).resolves.toMatchObject({
        channel: 'failed',
      });
      expect(channelMessages.deleteMessage).toHaveBeenCalledWith('700', '900');
      expect(errorLog.logError).toHaveBeenCalledTimes(1);
    });

    it('names a post it could neither store nor delete', async () => {
      const cleanupFailure = new Error('still down');
      records.setChannelMessageId.mockRejectedValue(failure);
      channelMessages.deleteMessage.mockRejectedValue(cleanupFailure);

      await expect(service.nominate(input)).resolves.toMatchObject({
        channel: 'failed',
      });
      expect(errorLog.logError.mock.calls.map((call) => call[2])).toEqual([
        cleanupFailure,
        failure,
      ]);
      expect(errorLog.logError.mock.calls[0]?.[1]).toContain('message 900');
    });
  });

  describe('post', () => {
    it('posts a nomination that is already stored', async () => {
      await expect(service.post(5)).resolves.toBe('updated');

      expect(records.create).not.toHaveBeenCalled();
      expect(nominations.findById).toHaveBeenCalledWith(5);
      expect(channelMessages.postMessage).toHaveBeenCalledTimes(1);
      expect(records.setChannelMessageId).toHaveBeenCalledWith(5, '900');
    });
  });

  describe('TP links', () => {
    /** The TP URLs the posted message was built with. */
    async function postedUrls() {
      await expect(service.post(5)).resolves.toBe('updated');
      expect(channelMessages.postMessage).toHaveBeenCalledTimes(1);
      return message.build.mock.calls[0]?.[2];
    }

    it("links the roster and the nomination's match", async () => {
      nominations.findById.mockResolvedValue(
        nominationDetail({
          matchId: 9,
          matchName: 'Final',
          matchPlayedAt: new Date('2026-12-01T18:00:00Z'),
        }),
      );

      await expect(postedUrls()).resolves.toEqual({
        rosterUrls: ['roster-url'],
        matchUrl: 'match-url',
      });
      expect(players.findById).toHaveBeenCalledWith(7);
      expect(playerDeath.getKillerInfo).toHaveBeenCalledWith(7);
      expect(tpLinks.teamEraLinks).toHaveBeenCalledWith([70]);
      expect(tpLinks.matchLink).toHaveBeenCalledWith(9, 32);
    });

    it('looks up no match for a nomination without one', async () => {
      await expect(postedUrls()).resolves.toEqual({
        rosterUrls: ['roster-url'],
        matchUrl: undefined,
      });
      expect(tpLinks.matchLink).not.toHaveBeenCalled();
    });

    it('links no roster when the team era has none in TP', async () => {
      tpLinks.teamEraLinks.mockResolvedValue(new Map());

      await expect(postedUrls()).resolves.toMatchObject({ rosterUrls: [] });
    });

    it.each(['retired', 'dead'] as const)(
      'links no roster for a %s player',
      async (status) => {
        players.findById.mockResolvedValue({ ...griff, status });

        await expect(postedUrls()).resolves.toMatchObject({ rosterUrls: [] });
        expect(tpLinks.teamEraLinks).not.toHaveBeenCalled();
      },
    );

    it('links no roster for a player whose death is recorded in a match', async () => {
      playerDeath.getKillerInfo.mockResolvedValue({
        kind: 'unknown',
        viaFoul: false,
      });

      await expect(postedUrls()).resolves.toMatchObject({ rosterUrls: [] });
      expect(tpLinks.teamEraLinks).not.toHaveBeenCalled();
    });

    it('links no roster for a player that is not found', async () => {
      players.findById.mockResolvedValue(undefined);

      await expect(postedUrls()).resolves.toMatchObject({ rosterUrls: [] });
      expect(errorLog.logError).not.toHaveBeenCalled();
    });

    it.each(['player', 'death'])(
      'logs a failed %s lookup and posts without the roster',
      async (failing) => {
        if (failing === 'player') {
          players.findById.mockRejectedValue(failure);
        } else {
          playerDeath.getKillerInfo.mockRejectedValue(failure);
        }

        await expect(postedUrls()).resolves.toMatchObject({ rosterUrls: [] });
        expect(errorLog.logError.mock.calls).toEqual([
          [
            service['logger'],
            'Failed to look up whether player 7 is on a TP roster',
            failure,
          ],
        ]);
      },
    );

    it.each([
      ['player', 0],
      ['death', 1],
    ])(
      'logs a %s lookup that times out and posts without the roster',
      async (_label, readsBefore) => {
        for (let read = 0; read < readsBefore; read += 1) {
          databaseTimeout.runOrThrow.mockImplementationOnce(
            async (work) => work,
          );
        }
        stubDatabaseTimeoutRejectionOnce(databaseTimeout);

        await expect(postedUrls()).resolves.toMatchObject({ rosterUrls: [] });
        expect(errorLog.logError).toHaveBeenCalledWith(
          service['logger'],
          'Failed to look up whether player 7 is on a TP roster',
          new Error('Timed out reading the database'),
        );
      },
    );
  });

  describe('withdraw', () => {
    it('removes the nomination and deletes its post', async () => {
      await expect(service.withdraw(5, owner)).resolves.toEqual({
        outcome: 'removed',
        channel: 'updated',
      });
      expect(records.remove).toHaveBeenCalledWith(5, owner);
      expect(channelMessages.deleteMessage).toHaveBeenCalledWith('700', '900');
    });

    it('deletes nothing for a refused removal', async () => {
      records.remove.mockResolvedValue({ outcome: 'not_owner' });

      await expect(service.withdraw(5, owner)).resolves.toEqual({
        outcome: 'not_owner',
      });
      expect(channelMessages.deleteMessage).not.toHaveBeenCalled();
    });

    it.each([
      ['700', 'updated'],
      [undefined, 'not-configured'],
    ] as const)(
      'has nothing to delete without a post (channel %s)',
      async (channelId, channel) => {
        config.getNominationsDiscordChannelId.mockReturnValue(channelId);
        records.remove.mockResolvedValue({
          outcome: 'removed',
          channelMessageId: null,
        });

        await expect(service.withdraw(5, owner)).resolves.toEqual({
          outcome: 'removed',
          channel,
        });
        expect(channelMessages.deleteMessage).not.toHaveBeenCalled();
      },
    );

    it('warns about a post it cannot reach without a channel', async () => {
      config.getNominationsDiscordChannelId.mockReturnValue(undefined);
      const warn = vi
        .spyOn(service['logger'], 'warn')
        .mockImplementation(() => undefined);

      await expect(service.withdraw(5, owner)).resolves.toEqual({
        outcome: 'removed',
        channel: 'failed',
      });
      expect(warn.mock.calls).toEqual([
        [
          'Message 900 of removed nomination 5 stays posted: no nominations channel is configured',
        ],
      ]);
    });

    it('keeps the removal and logs when deleting fails', async () => {
      channelMessages.deleteMessage.mockRejectedValue(failure);

      await expect(service.withdraw(5, owner)).resolves.toEqual({
        outcome: 'removed',
        channel: 'failed',
      });
      expect(errorLog.logError).toHaveBeenCalledWith(
        service['logger'],
        'Failed to delete message 900 of removed nomination 5 in channel 700',
        failure,
      );
    });
  });
});
