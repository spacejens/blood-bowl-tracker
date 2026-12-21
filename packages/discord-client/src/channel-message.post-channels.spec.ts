import { Test } from '@nestjs/testing';
import type { Mock } from 'vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mock, type MockProxy } from 'vitest-mock-extended';

vi.mock('discord.js', async () =>
  (await import('./discord-js-mock.test-helpers.js')).discordJsModuleMock(),
);

import type { REST } from 'discord.js';
import { Routes } from 'discord.js';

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
const MEDIA = { id: '123', guild_id: '777', type: 16 };
const TEXT = { id: '123', guild_id: '777', type: 0 };
const ANNOUNCEMENT = { id: '123', guild_id: '777', type: 5 };
const BODY = { content: 'hello' };

describe('ChannelMessageService in a forum or media channel', () => {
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

  describe('postMessage', () => {
    it.each([
      ['forum', FORUM],
      ['media', MEDIA],
    ])(
      'starts a post in a %s channel and resolves to its thread id',
      async (_kind, channel) => {
        discord.rest.get.mockResolvedValueOnce(channel);
        discord.rest.post.mockResolvedValue({ id: '555' });

        await expect(
          service.postMessage('123', BODY, { title: 'Wanted: Grim' }),
        ).resolves.toBe('555');

        expect(Routes.channel).toHaveBeenCalledWith('123');
        expect(Routes.threads).toHaveBeenCalledWith('123');
        expect(Routes.channelMessages).not.toHaveBeenCalled();
        expect(discord.rest.post).toHaveBeenCalledWith(
          '/fake/channels/123/threads',
          { body: { name: 'Wanted: Grim', message: BODY } },
        );
      },
    );

    it('uploads a photo with the starter message of the post', async () => {
      discord.rest.get.mockResolvedValueOnce(FORUM);
      discord.rest.post.mockResolvedValue({ id: '555' });
      const data = Buffer.from('png-bytes');

      await service.postMessage('123', BODY, {
        title: 'Wanted: Grim',
        photo: { name: 'wanted.png', data },
      });

      expect(discord.rest.post).toHaveBeenCalledWith(
        '/fake/channels/123/threads',
        {
          body: {
            name: 'Wanted: Grim',
            message: {
              content: 'hello',
              attachments: [{ id: 0, filename: 'wanted.png' }],
            },
          },
          files: [{ name: 'wanted.png', data }],
        },
      );
    });

    it('keeps a title of exactly 100 characters whole', async () => {
      discord.rest.get.mockResolvedValueOnce(FORUM);
      discord.rest.post.mockResolvedValue({ id: '555' });
      const title = 'y'.repeat(100);

      await service.postMessage('123', BODY, { title });

      expect(discord.rest.post).toHaveBeenCalledWith(
        '/fake/channels/123/threads',
        { body: { name: title, message: BODY } },
      );
    });

    it('cuts a longer title to 100 characters, ending in an ellipsis', async () => {
      discord.rest.get.mockResolvedValueOnce(FORUM);
      discord.rest.post.mockResolvedValue({ id: '555' });

      await service.postMessage('123', BODY, { title: 'x'.repeat(101) });

      const name = `${'x'.repeat(99)}…`;
      expect(name).toHaveLength(100);
      expect(discord.rest.post).toHaveBeenCalledWith(
        '/fake/channels/123/threads',
        { body: { name, message: BODY } },
      );
    });

    it('never splits an emoji when cutting a longer title', async () => {
      discord.rest.get.mockResolvedValueOnce(FORUM);
      discord.rest.post.mockResolvedValue({ id: '555' });

      await service.postMessage('123', BODY, {
        title: `${'x'.repeat(98)}😀😀😀`,
      });

      const name = `${'x'.repeat(98)}😀…`;
      expect(discord.rest.post).toHaveBeenCalledWith(
        '/fake/channels/123/threads',
        { body: { name, message: BODY } },
      );
    });

    it('rejects a post without a title and posts nothing', async () => {
      discord.rest.get.mockResolvedValueOnce(FORUM);

      await expect(service.postMessage('123', BODY)).rejects.toThrow(
        'Posting in forum or media channel 123 needs a title',
      );
      expect(discord.rest.post).not.toHaveBeenCalled();
    });

    it.each([
      ['text', TEXT],
      ['announcement', ANNOUNCEMENT],
    ])(
      'posts a plain message in a %s channel, ignoring the title',
      async (_kind, channel) => {
        discord.rest.get.mockResolvedValueOnce(channel);
        discord.rest.post.mockResolvedValue({ id: '999' });

        await expect(
          service.postMessage('123', BODY, { title: 'Wanted: Grim' }),
        ).resolves.toBe('999');

        expect(Routes.threads).not.toHaveBeenCalled();
        expect(discord.rest.post).toHaveBeenCalledWith(
          '/fake/channels/123/messages',
          { body: BODY },
        );
      },
    );

    it('propagates a failed channel lookup without posting', async () => {
      discord.rest.get.mockRejectedValueOnce(new Error('503'));

      await expect(
        service.postMessage('123', BODY, { title: 'Wanted: Grim' }),
      ).rejects.toThrow('503');
      expect(discord.rest.post).not.toHaveBeenCalled();
    });
  });

  it('asks Discord for the channel once, whatever the calls that need it', async () => {
    discord.rest.get
      .mockResolvedValueOnce(FORUM)
      .mockRejectedValueOnce(new MockDiscordAPIError(10003));
    discord.rest.post.mockResolvedValue({ id: '555' });
    discord.rest.delete.mockResolvedValue(undefined);

    await expect(service.findGuildId('123')).resolves.toBe('777');
    await service.postMessage('123', BODY, { title: 'Wanted: Grim' });
    await service.deleteMessage('123', '444');
    await expect(service.readPhoto('123', '444')).resolves.toBeUndefined();

    expect(Routes.channel).toHaveBeenCalledWith('123');
    expect(
      discord.rest.get.mock.calls.filter(
        ([route]) => route === '/fake/channels/123',
      ),
    ).toHaveLength(1);
  });

  describe('deleteMessage', () => {
    it('deletes the post’s thread', async () => {
      discord.rest.get.mockResolvedValueOnce(FORUM);
      discord.rest.delete.mockResolvedValue(undefined);

      await service.deleteMessage('123', '555');

      expect(Routes.channel).toHaveBeenCalledWith('555');
      expect(Routes.channelMessage).not.toHaveBeenCalled();
      expect(discord.rest.delete).toHaveBeenCalledWith('/fake/channels/555');
    });

    it('treats a post that no longer exists as deleted', async () => {
      discord.rest.get.mockResolvedValueOnce(MEDIA);
      discord.rest.delete.mockRejectedValue(new MockDiscordAPIError(10003));

      await expect(
        service.deleteMessage('123', '555'),
      ).resolves.toBeUndefined();
    });

    it('propagates any other Discord error', async () => {
      discord.rest.get.mockResolvedValueOnce(FORUM);
      const error = new MockDiscordAPIError(50013);
      discord.rest.delete.mockRejectedValue(error);

      await expect(service.deleteMessage('123', '555')).rejects.toBe(error);
    });
  });

  describe('readPhoto', () => {
    let fetchMock: Mock;

    beforeEach(() => {
      fetchMock = vi.fn();
      vi.stubGlobal('fetch', fetchMock);
    });

    it('reads the starter message from the post’s own thread', async () => {
      discord.rest.get.mockResolvedValueOnce(FORUM).mockResolvedValueOnce({
        id: '555',
        attachments: [
          {
            filename: 'wanted.png',
            content_type: 'image/png',
            url: 'https://cdn/wanted.png',
          },
        ],
      });
      fetchMock.mockResolvedValue(
        new Response(new Uint8Array([1, 2]), { status: 200 }),
      );

      await expect(service.readPhoto('123', '555')).resolves.toEqual({
        name: 'wanted.png',
        data: Buffer.from([1, 2]),
      });
      expect(Routes.channelMessage).toHaveBeenCalledWith('555', '555');
      expect(discord.rest.get).toHaveBeenLastCalledWith(
        '/fake/channels/555/messages/555',
      );
    });

    it.each([
      ['post', 10003],
      ['starter message', 10008],
    ])(
      'resolves undefined when the %s no longer exists',
      async (_what, code) => {
        discord.rest.get
          .mockResolvedValueOnce(FORUM)
          .mockRejectedValueOnce(new MockDiscordAPIError(code));

        await expect(service.readPhoto('123', '555')).resolves.toBeUndefined();
        expect(fetchMock).not.toHaveBeenCalled();
      },
    );

    it('propagates any other Discord error', async () => {
      const error = new MockDiscordAPIError(50001);
      discord.rest.get
        .mockResolvedValueOnce(FORUM)
        .mockRejectedValueOnce(error);

      await expect(service.readPhoto('123', '555')).rejects.toBe(error);
    });
  });

  describe('findChannel', () => {
    it.each([
      ['forum', FORUM, true],
      ['media', MEDIA, true],
      ['text', TEXT, false],
      ['announcement', ANNOUNCEMENT, false],
    ])(
      'tells the guild of a %s channel and whether it holds posts',
      async (_kind, channel, holdsPosts) => {
        discord.rest.get.mockResolvedValueOnce(channel);

        await expect(service.findChannel('123')).resolves.toEqual({
          guildId: '777',
          holdsPosts,
        });
      },
    );

    it('shares what it asked Discord with findGuildId', async () => {
      discord.rest.get.mockResolvedValueOnce(FORUM);

      await service.findChannel('123');
      await expect(service.findGuildId('123')).resolves.toBe('777');

      expect(discord.rest.get).toHaveBeenCalledTimes(1);
    });
  });

  describe('in a text channel, an unknown channel is not a missing message', () => {
    it('propagates it from deleteMessage', async () => {
      discord.rest.get.mockResolvedValueOnce(TEXT);
      const error = new MockDiscordAPIError(10003);
      discord.rest.delete.mockRejectedValue(error);

      await expect(service.deleteMessage('123', '456')).rejects.toBe(error);
    });

    it('propagates it from readPhoto', async () => {
      const error = new MockDiscordAPIError(10003);
      discord.rest.get.mockResolvedValueOnce(TEXT).mockRejectedValueOnce(error);

      await expect(service.readPhoto('123', '456')).rejects.toBe(error);
    });
  });
});
