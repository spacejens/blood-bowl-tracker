import { Test } from '@nestjs/testing';
import type { Mock } from 'vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mock, type MockProxy } from 'vitest-mock-extended';

vi.mock('discord.js', async () =>
  (await import('./discord-js-mock.test-helpers.js')).discordJsModuleMock(),
);

import type { REST } from 'discord.js';
import { ComponentType, Routes } from 'discord.js';

import { ChannelMessageService } from './channel-message.service';
import { DISCORD_BOT_TOKEN } from './discord-client.service';
import type { DiscordJsMocks } from './discord-js-mock.test-helpers';
import {
  installDiscordJsMocks,
  MockDiscordAPIError,
  resetDiscordJsMocks,
} from './discord-js-mock.test-helpers';
import { DiscordRestFactoryService } from './discord-rest-factory.service';

const TEXT_CHANNEL = { id: '123', guild_id: '777', type: 0 };

describe('ChannelMessageService', () => {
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

  it('builds one REST client with the bot token and reuses it', async () => {
    discord.rest.get.mockResolvedValueOnce(TEXT_CHANNEL);
    discord.rest.post.mockResolvedValue({ id: '1' });

    await service.postMessage('123', { content: 'one' });
    await service.postMessage('123', { content: 'two' });

    expect(restFactory.create).toHaveBeenCalledTimes(1);
    expect(restFactory.create).toHaveBeenCalledWith('my-token');
    expect(discord.rest.get).toHaveBeenCalledTimes(1);
  });

  it('posts the body to the channel and resolves to the message id', async () => {
    discord.rest.get.mockResolvedValueOnce(TEXT_CHANNEL);
    discord.rest.post.mockResolvedValue({ id: '999' });
    const body = { content: 'hello' };

    await expect(service.postMessage('123', body)).resolves.toBe('999');

    expect(Routes.channel).toHaveBeenCalledWith('123');
    expect(Routes.channelMessages).toHaveBeenCalledWith('123');
    expect(discord.rest.post).toHaveBeenCalledWith(
      '/fake/channels/123/messages',
      { body },
    );
  });

  it('uploads a photo with the message as its first file', async () => {
    discord.rest.get.mockResolvedValueOnce(TEXT_CHANNEL);
    discord.rest.post.mockResolvedValue({ id: '999' });
    const body = { content: 'hello' };
    const data = Buffer.from('png-bytes');

    await expect(
      service.postMessage('123', body, { photo: { name: 'wanted.png', data } }),
    ).resolves.toBe('999');

    expect(discord.rest.post).toHaveBeenCalledWith(
      '/fake/channels/123/messages',
      {
        body: {
          content: 'hello',
          attachments: [{ id: 0, filename: 'wanted.png' }],
        },
        files: [{ name: 'wanted.png', data }],
      },
    );
  });

  describe('readPhoto', () => {
    let fetchMock: Mock;

    beforeEach(() => {
      fetchMock = vi.fn();
      vi.stubGlobal('fetch', fetchMock);
      discord.rest.get.mockResolvedValueOnce(TEXT_CHANNEL);
    });

    const message = (attachments: object[]) => ({ id: '456', attachments });

    it('downloads the first image attachment of the message', async () => {
      discord.rest.get.mockResolvedValue(
        message([
          {
            filename: 'notes.txt',
            content_type: 'text/plain',
            url: 'https://cdn/notes.txt',
          },
          {
            filename: 'wanted.png',
            content_type: 'image/png',
            url: 'https://cdn/wanted.png',
          },
          {
            filename: 'other.jpg',
            content_type: 'image/jpeg',
            url: 'https://cdn/other.jpg',
          },
        ]),
      );
      fetchMock.mockResolvedValue(
        new Response(new Uint8Array([1, 2, 3]), { status: 200 }),
      );

      const photo = await service.readPhoto('123', '456');

      expect(Routes.channelMessage).toHaveBeenCalledWith('123', '456');
      expect(discord.rest.get).toHaveBeenCalledWith(
        '/fake/channels/123/messages/456',
      );
      expect(fetchMock).toHaveBeenCalledWith('https://cdn/wanted.png', {
        signal: expect.any(AbortSignal) as AbortSignal,
      });
      expect(photo).toEqual({
        name: 'wanted.png',
        data: Buffer.from([1, 2, 3]),
      });
    });

    describe('on a Components V2 message, where Discord lists no attachments', () => {
      const photoMedia = {
        url: 'https://cdn.discordapp.com/attachments/1/2/wanted.png?ex=abc&hm=def',
        proxy_url: 'https://media.discordapp.net/attachments/1/2/wanted.png',
        content_type: 'image/png',
        attachment_id: '2',
      };
      const v2Message = (components: object[]) => ({
        id: '456',
        attachments: [],
        components,
      });

      it('downloads the image of a media gallery inside a container', async () => {
        discord.rest.get.mockResolvedValue(
          v2Message([
            {
              type: 17,
              components: [
                { type: 10, content: '## Wanted' },
                { type: 12, items: [{ media: photoMedia }] },
              ],
            },
            { type: 1, components: [{ type: 2, label: 'Karcheres' }] },
          ]),
        );
        fetchMock.mockResolvedValue(
          new Response(new Uint8Array([4, 5]), { status: 200 }),
        );

        const photo = await service.readPhoto('123', '456');

        expect(fetchMock).toHaveBeenCalledWith(photoMedia.url, {
          signal: expect.any(AbortSignal) as AbortSignal,
        });
        expect(photo).toEqual({
          name: 'wanted.png',
          data: Buffer.from([4, 5]),
        });
      });

      it('downloads the image of a top-level media gallery', async () => {
        discord.rest.get.mockResolvedValue(
          v2Message([{ type: 12, items: [{ media: photoMedia }] }]),
        );
        fetchMock.mockResolvedValue(
          new Response(new Uint8Array([6]), { status: 200 }),
        );

        await expect(service.readPhoto('123', '456')).resolves.toEqual({
          name: 'wanted.png',
          data: Buffer.from([6]),
        });
      });

      it('downloads the image of a media gallery inside a collapsible item', async () => {
        discord.rest.get.mockResolvedValue(
          v2Message([
            {
              type: ComponentType.Collapsible,
              items: [
                { label: 'Rules', components: [{ type: 10, content: 'Text' }] },
                {
                  label: 'Photo',
                  components: [{ type: 12, items: [{ media: photoMedia }] }],
                },
              ],
            },
          ]),
        );
        fetchMock.mockResolvedValue(
          new Response(new Uint8Array([9]), { status: 200 }),
        );

        await expect(service.readPhoto('123', '456')).resolves.toEqual({
          name: 'wanted.png',
          data: Buffer.from([9]),
        });
      });

      it('names the photo after its content type when the URL has no usable file name', async () => {
        discord.rest.get.mockResolvedValue(
          v2Message([
            {
              type: 12,
              items: [
                {
                  media: {
                    url: 'https://cdn.discordapp.com/',
                    content_type: 'image/webp',
                  },
                },
              ],
            },
          ]),
        );
        fetchMock.mockResolvedValue(
          new Response(new Uint8Array([7]), { status: 200 }),
        );

        await expect(service.readPhoto('123', '456')).resolves.toEqual({
          name: 'photo.webp',
          data: Buffer.from([7]),
        });
      });

      it('downloads gallery media without a content type when its URL names an image file', async () => {
        discord.rest.get.mockResolvedValue(
          v2Message([
            {
              type: 12,
              items: [
                { media: { url: 'https://cdn.discordapp.com/a/b/notes.txt' } },
                {
                  media: {
                    url: 'https://cdn.discordapp.com/a/b/Wanted.JPEG?ex=1',
                  },
                },
              ],
            },
          ]),
        );
        fetchMock.mockResolvedValue(
          new Response(new Uint8Array([8]), { status: 200 }),
        );

        await expect(service.readPhoto('123', '456')).resolves.toEqual({
          name: 'Wanted.JPEG',
          data: Buffer.from([8]),
        });
      });

      it('still skips gallery media whose content type is not an image, whatever its URL', async () => {
        discord.rest.get.mockResolvedValue(
          v2Message([
            {
              type: 12,
              items: [
                {
                  media: {
                    url: 'https://cdn/clip.png',
                    content_type: 'video/mp4',
                  },
                },
              ],
            },
          ]),
        );

        await expect(service.readPhoto('123', '456')).resolves.toBeUndefined();
        expect(fetchMock).not.toHaveBeenCalled();
      });

      it('skips gallery media that is not an image', async () => {
        discord.rest.get.mockResolvedValue(
          v2Message([
            {
              type: 17,
              components: [
                {
                  type: 12,
                  items: [
                    {
                      media: {
                        url: 'https://cdn/clip.mp4',
                        content_type: 'video/mp4',
                      },
                    },
                    { media: { url: 'https://cdn/unknown' } },
                  ],
                },
              ],
            },
          ]),
        );

        await expect(service.readPhoto('123', '456')).resolves.toBeUndefined();
        expect(fetchMock).not.toHaveBeenCalled();
      });

      it('resolves undefined for a message with components but no gallery', async () => {
        discord.rest.get.mockResolvedValue(
          v2Message([
            { type: 17, components: [{ type: 10, content: 'No photo' }] },
          ]),
        );

        await expect(service.readPhoto('123', '456')).resolves.toBeUndefined();
        expect(fetchMock).not.toHaveBeenCalled();
      });
    });

    it('resolves undefined for a message without an image attachment', async () => {
      discord.rest.get.mockResolvedValue(
        message([
          {
            filename: 'notes.txt',
            content_type: 'text/plain',
            url: 'https://cdn/notes.txt',
          },
          { filename: 'unknown', url: 'https://cdn/unknown' },
        ]),
      );

      await expect(service.readPhoto('123', '456')).resolves.toBeUndefined();
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('resolves undefined for a message with no attachments', async () => {
      discord.rest.get.mockResolvedValue(message([]));

      await expect(service.readPhoto('123', '456')).resolves.toBeUndefined();
    });

    it('resolves undefined for a message that no longer exists', async () => {
      discord.rest.get.mockRejectedValueOnce(new MockDiscordAPIError(10008));

      await expect(service.readPhoto('123', '456')).resolves.toBeUndefined();
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('propagates any other Discord error', async () => {
      const error = new MockDiscordAPIError(50001);
      discord.rest.get.mockRejectedValueOnce(error);

      await expect(service.readPhoto('123', '456')).rejects.toBe(error);
    });

    it('rejects a download that does not answer OK', async () => {
      discord.rest.get.mockResolvedValue(
        message([
          {
            filename: 'wanted.png',
            content_type: 'image/png',
            url: 'https://cdn/wanted.png',
          },
        ]),
      );
      fetchMock.mockResolvedValue(new Response(null, { status: 404 }));

      await expect(service.readPhoto('123', '456')).rejects.toThrow(
        'Downloading photo wanted.png of message 456 in channel 123 failed with status 404',
      );
    });

    it('propagates a failed download', async () => {
      discord.rest.get.mockResolvedValue(
        message([
          {
            filename: 'wanted.png',
            content_type: 'image/png',
            url: 'https://cdn/wanted.png',
          },
        ]),
      );
      const error = new TypeError('fetch failed');
      fetchMock.mockRejectedValue(error);

      await expect(service.readPhoto('123', '456')).rejects.toBe(error);
    });

    it('rejects when the body fails after the headers arrive', async () => {
      discord.rest.get.mockResolvedValue(
        message([
          {
            filename: 'wanted.png',
            content_type: 'image/png',
            url: 'https://cdn/wanted.png',
          },
        ]),
      );
      const error = new TypeError('terminated');
      fetchMock.mockResolvedValue({
        ok: true,
        arrayBuffer: () => Promise.reject(error),
      });

      await expect(service.readPhoto('123', '456')).rejects.toBe(error);
    });

    it('aborts the download at the 15 second deadline', async () => {
      vi.useFakeTimers();
      // Node's own AbortSignal.timeout ignores fake timers, so it is stood in
      // for by one scheduled on them.
      vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms: number) => {
        const controller = new AbortController();
        setTimeout(() => {
          controller.abort();
        }, ms);
        return controller.signal;
      });
      try {
        discord.rest.get.mockResolvedValue(
          message([
            {
              filename: 'wanted.png',
              content_type: 'image/png',
              url: 'https://cdn/wanted.png',
            },
          ]),
        );
        fetchMock.mockReturnValue(new Promise(() => undefined));

        const pending = service.readPhoto('123', '456');
        void pending.catch(() => undefined);
        await vi.advanceTimersByTimeAsync(0);
        const init = fetchMock.mock.calls[0]?.[1] as { signal: AbortSignal };

        await vi.advanceTimersByTimeAsync(14_999);
        expect(init.signal.aborted).toBe(false);
        await vi.advanceTimersByTimeAsync(1);
        expect(init.signal.aborted).toBe(true);
      } finally {
        vi.useRealTimers();
        vi.restoreAllMocks();
      }
    });
  });

  it('propagates a failed post', async () => {
    discord.rest.get.mockResolvedValueOnce(TEXT_CHANNEL);
    discord.rest.post.mockRejectedValue(new Error('403 Missing Access'));

    await expect(service.postMessage('123', { content: 'hi' })).rejects.toThrow(
      '403 Missing Access',
    );
  });

  it('deletes the message from the channel', async () => {
    discord.rest.get.mockResolvedValueOnce(TEXT_CHANNEL);
    discord.rest.delete.mockResolvedValue(undefined);

    await service.deleteMessage('123', '456');

    expect(Routes.channelMessage).toHaveBeenCalledWith('123', '456');
    expect(discord.rest.delete).toHaveBeenCalledWith(
      '/fake/channels/123/messages/456',
    );
  });

  it('treats a message that no longer exists as deleted', async () => {
    discord.rest.get.mockResolvedValueOnce(TEXT_CHANNEL);
    discord.rest.delete.mockRejectedValue(new MockDiscordAPIError(10008));

    await expect(service.deleteMessage('123', '456')).resolves.toBeUndefined();
  });

  it('propagates any other Discord error on delete', async () => {
    discord.rest.get.mockResolvedValueOnce(TEXT_CHANNEL);
    const error = new MockDiscordAPIError(50013);
    discord.rest.delete.mockRejectedValue(error);

    await expect(service.deleteMessage('123', '456')).rejects.toBe(error);
  });

  it('propagates a non-Discord error on delete', async () => {
    discord.rest.get.mockResolvedValueOnce(TEXT_CHANNEL);
    const error = new Error('socket hang up');
    discord.rest.delete.mockRejectedValue(error);

    await expect(service.deleteMessage('123', '456')).rejects.toBe(error);
  });

  it('looks up the guild the channel belongs to', async () => {
    discord.rest.get.mockResolvedValue({ id: '123', guild_id: '777' });

    await expect(service.findGuildId('123')).resolves.toBe('777');

    expect(Routes.channel).toHaveBeenCalledWith('123');
    expect(discord.rest.get).toHaveBeenCalledWith('/fake/channels/123');
  });

  it('asks Discord once per channel and answers later calls from memory', async () => {
    discord.rest.get
      .mockResolvedValueOnce({ id: '123', guild_id: 'guild-a' })
      .mockResolvedValueOnce({ id: '456', guild_id: 'guild-b' });

    await service.findGuildId('123');
    await expect(service.findGuildId('123')).resolves.toBe('guild-a');
    await expect(service.findGuildId('456')).resolves.toBe('guild-b');

    expect(discord.rest.get).toHaveBeenCalledTimes(2);
  });

  it('resolves undefined for a channel outside any guild, and remembers it', async () => {
    discord.rest.get.mockResolvedValue({ id: '123' });

    await expect(service.findGuildId('123')).resolves.toBeUndefined();
    await expect(service.findGuildId('123')).resolves.toBeUndefined();

    expect(discord.rest.get).toHaveBeenCalledTimes(1);
  });

  it('propagates a failed lookup and remembers nothing, so the next call retries', async () => {
    discord.rest.get
      .mockRejectedValueOnce(new Error('503 Service Unavailable'))
      .mockResolvedValueOnce({ id: '123', guild_id: '777' });

    await expect(service.findGuildId('123')).rejects.toThrow(
      '503 Service Unavailable',
    );
    await expect(service.findGuildId('123')).resolves.toBe('777');

    expect(discord.rest.get).toHaveBeenCalledTimes(2);
  });
});
