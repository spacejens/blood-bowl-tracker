import { Test } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('discord.js', async () =>
  (await import('./discord-js-mock.test-helpers.js')).discordJsModuleMock(),
);

import { REST, Routes } from 'discord.js';

import { ChannelMessageService } from './channel-message.service';
import { DISCORD_BOT_TOKEN } from './discord-client.service';
import type { DiscordJsMocks } from './discord-js-mock.test-helpers';
import {
  installDiscordJsMocks,
  MockDiscordAPIError,
  resetDiscordJsMocks,
} from './discord-js-mock.test-helpers';

describe('ChannelMessageService', () => {
  let service: ChannelMessageService;
  let discord: DiscordJsMocks;

  beforeEach(async () => {
    // Clears call history on the module mock's own spies (`REST`, `Routes.*`).
    vi.clearAllMocks();
    discord = installDiscordJsMocks();
    discord.rest.setToken.mockReturnValue(discord.rest);
    const moduleRef = await Test.createTestingModule({
      providers: [
        ChannelMessageService,
        { provide: DISCORD_BOT_TOKEN, useValue: 'my-token' },
      ],
    }).compile();
    service = moduleRef.get(ChannelMessageService);
  });

  afterEach(() => {
    resetDiscordJsMocks();
  });

  it('builds one REST client with the bot token and reuses it', async () => {
    discord.rest.post.mockResolvedValue({ id: '1' });

    await service.postMessage('123', { content: 'one' });
    await service.postMessage('123', { content: 'two' });

    expect(REST).toHaveBeenCalledTimes(1);
    expect(REST).toHaveBeenCalledWith({ version: '10' });
    expect(discord.rest.setToken).toHaveBeenCalledWith('my-token');
  });

  it('posts the body to the channel and resolves to the message id', async () => {
    discord.rest.post.mockResolvedValue({ id: '999' });
    const body = { content: 'hello' };

    await expect(service.postMessage('123', body)).resolves.toBe('999');

    expect(Routes.channelMessages).toHaveBeenCalledWith('123');
    expect(discord.rest.post).toHaveBeenCalledWith(
      '/fake/channels/123/messages',
      { body },
    );
  });

  it('propagates a failed post', async () => {
    discord.rest.post.mockRejectedValue(new Error('403 Missing Access'));

    await expect(service.postMessage('123', { content: 'hi' })).rejects.toThrow(
      '403 Missing Access',
    );
  });

  it('deletes the message from the channel', async () => {
    discord.rest.delete.mockResolvedValue(undefined);

    await service.deleteMessage('123', '456');

    expect(Routes.channelMessage).toHaveBeenCalledWith('123', '456');
    expect(discord.rest.delete).toHaveBeenCalledWith(
      '/fake/channels/123/messages/456',
    );
  });

  it('treats a message that no longer exists as deleted', async () => {
    discord.rest.delete.mockRejectedValue(new MockDiscordAPIError(10008));

    await expect(service.deleteMessage('123', '456')).resolves.toBeUndefined();
  });

  it('propagates any other Discord error on delete', async () => {
    const error = new MockDiscordAPIError(50013);
    discord.rest.delete.mockRejectedValue(error);

    await expect(service.deleteMessage('123', '456')).rejects.toBe(error);
  });

  it('propagates a non-Discord error on delete', async () => {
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
