import { Test } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mock, type MockProxy } from 'vitest-mock-extended';

vi.mock('discord.js', async () =>
  (await import('./discord-js-mock.test-helpers.js')).discordJsModuleMock(),
);

import type { REST } from 'discord.js';

import { ChannelMessageService } from './channel-message.service';
import { DISCORD_BOT_TOKEN } from './discord-client.service';
import type { DiscordJsMocks } from './discord-js-mock.test-helpers';
import {
  installDiscordJsMocks,
  MockDiscordAPIError,
  resetDiscordJsMocks,
} from './discord-js-mock.test-helpers';
import { DiscordRestFactoryService } from './discord-rest-factory.service';

const FORUM = { id: '123', guild_id: '777', type: 15 };
const TEXT = { id: '123', guild_id: '777', type: 0 };
const BODY = { content: 'hello' };

describe('ChannelMessageService messages of several parts', () => {
  let service: ChannelMessageService;
  let discord: DiscordJsMocks;
  let restFactory: MockProxy<DiscordRestFactoryService>;

  beforeEach(async () => {
    // Clears call history on the module mock's own spies (`Routes.*`).
    vi.clearAllMocks();
    discord = installDiscordJsMocks();
    restFactory = mock<DiscordRestFactoryService>();
    restFactory.create.mockReturnValue(discord.rest as unknown as REST);
    const moduleRef = await Test.createTestingModule({
      providers: [
        ChannelMessageService,
        { provide: DISCORD_BOT_TOKEN, useValue: 'my-token' },
        { provide: DiscordRestFactoryService, useValue: restFactory },
      ],
    }).compile();
    service = moduleRef.get(ChannelMessageService);
  });

  afterEach(() => {
    resetDiscordJsMocks();
    vi.unstubAllGlobals();
  });

  describe('editMessage', () => {
    it('edits a message in a text channel', async () => {
      discord.rest.get.mockResolvedValueOnce(TEXT);

      await expect(
        service.editMessage({ channelId: '123', messageId: '9' }, BODY),
      ).resolves.toBe(true);
      expect(discord.rest.patch.mock.calls).toEqual([
        ['/fake/channels/123/messages/9', { body: BODY }],
      ]);
    });

    it.each([
      ['the starter message of a post', { messageId: '9' }, '9'],
      ['a later message of a post', { messageId: '10', postId: '9' }, '10'],
    ])('edits %s in its thread', async (_name, location, messageId) => {
      discord.rest.get.mockResolvedValueOnce(FORUM);

      await service.editMessage({ channelId: '123', ...location }, BODY);

      expect(discord.rest.patch).toHaveBeenCalledWith(
        `/fake/channels/9/messages/${messageId}`,
        { body: BODY },
      );
    });

    it.each([
      ['message', TEXT, 10008],
      ['message in a post', FORUM, 10008],
      ['post', FORUM, 10003],
    ])('says so when the %s is gone', async (_name, channel, code) => {
      discord.rest.get.mockResolvedValueOnce(channel);
      discord.rest.patch.mockRejectedValue(new MockDiscordAPIError(code));

      await expect(
        service.editMessage({ channelId: '123', messageId: '9' }, BODY),
      ).resolves.toBe(false);
    });

    it('opens an archived post again, then edits', async () => {
      discord.rest.get.mockResolvedValueOnce(FORUM);
      discord.rest.patch.mockRejectedValueOnce(new MockDiscordAPIError(50083));

      await expect(
        service.editMessage({ channelId: '123', messageId: '9' }, BODY),
      ).resolves.toBe(true);
      expect(discord.rest.patch.mock.calls).toEqual([
        ['/fake/channels/9/messages/9', { body: BODY }],
        ['/fake/channels/9', { body: { archived: false } }],
        ['/fake/channels/9/messages/9', { body: BODY }],
      ]);
    });

    it('passes on any other failure', async () => {
      const failure = new Error('down');
      discord.rest.get.mockResolvedValueOnce(TEXT);
      discord.rest.patch.mockRejectedValue(failure);

      await expect(
        service.editMessage({ channelId: '123', messageId: '9' }, BODY),
      ).rejects.toBe(failure);
    });
  });

  it.each([
    ['inside a post', FORUM, '/fake/channels/9/messages'],
    [
      'as an ordinary message in a text channel',
      TEXT,
      '/fake/channels/123/messages',
    ],
  ])('posts a further part %s', async (_name, channel, route) => {
    discord.rest.get.mockResolvedValueOnce(channel);
    discord.rest.post.mockResolvedValue({ id: '10' });

    await expect(
      service.postMessage('123', BODY, { title: 'T', postId: '9' }),
    ).resolves.toBe('10');
    expect(discord.rest.post).toHaveBeenCalledWith(route, { body: BODY });
  });

  it.each([
    {
      name: 'the whole post by its first message',
      channel: FORUM,
      messageId: '9',
      route: '/fake/channels/9',
    },
    {
      name: 'one later message of a post',
      channel: FORUM,
      messageId: '10',
      route: '/fake/channels/9/messages/10',
    },
    {
      name: 'one message in a text channel',
      channel: TEXT,
      messageId: '10',
      route: '/fake/channels/123/messages/10',
    },
  ])('deletes $name', async ({ channel, messageId, route }) => {
    discord.rest.get.mockResolvedValueOnce(channel);

    await service.deleteMessage('123', messageId, '9');

    expect(discord.rest.delete.mock.calls).toEqual([[route]]);
  });

  it('opens an archived post again, then deletes the message in it', async () => {
    discord.rest.get.mockResolvedValueOnce(FORUM);
    discord.rest.delete.mockRejectedValueOnce(new MockDiscordAPIError(50083));

    await service.deleteMessage('123', '10', '9');

    expect(discord.rest.patch.mock.calls).toEqual([
      ['/fake/channels/9', { body: { archived: false } }],
    ]);
    expect(discord.rest.delete.mock.calls).toEqual([
      ['/fake/channels/9/messages/10'],
      ['/fake/channels/9/messages/10'],
    ]);
  });
});
