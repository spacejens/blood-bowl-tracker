import { Test } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('discord.js', async () =>
  (await import('./discord-js-mock.test-helpers.js')).discordJsModuleMock(),
);

import { REST } from 'discord.js';

import type { DiscordJsMocks } from './discord-js-mock.test-helpers';
import {
  installDiscordJsMocks,
  resetDiscordJsMocks,
} from './discord-js-mock.test-helpers';
import { DiscordRestFactoryService } from './discord-rest-factory.service';

describe('DiscordRestFactoryService', () => {
  let service: DiscordRestFactoryService;
  let discord: DiscordJsMocks;

  beforeEach(async () => {
    // Clears call history on the module mock's own `REST` spy.
    vi.clearAllMocks();
    discord = installDiscordJsMocks();
    discord.rest.setToken.mockReturnValue(discord.rest);
    const moduleRef = await Test.createTestingModule({
      providers: [DiscordRestFactoryService],
    }).compile();
    service = moduleRef.get(DiscordRestFactoryService);
  });

  afterEach(() => {
    resetDiscordJsMocks();
  });

  it('builds a v10 client on the global fetch with a 30s timeout', () => {
    service.create('my-token');

    expect(REST).toHaveBeenCalledWith({
      version: '10',
      timeout: 30_000,
      makeRequest: fetch,
    });
  });

  it('authorizes the client with the given token and returns it', () => {
    const rest = service.create('my-token');

    expect(discord.rest.setToken).toHaveBeenCalledWith('my-token');
    expect(rest).toBe(discord.rest);
  });

  it('builds a new client on every call', () => {
    service.create('one');
    service.create('two');

    expect(REST).toHaveBeenCalledTimes(2);
  });
});
