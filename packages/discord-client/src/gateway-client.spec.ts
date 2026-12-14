import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('discord.js', async () =>
  (await import('./discord-js-mock.test-helpers.js')).discordJsModuleMock(),
);

import { Client, GatewayIntentBits } from 'discord.js';

import {
  installDiscordJsMocks,
  resetDiscordJsMocks,
} from './discord-js-mock.test-helpers';
import { createGatewayClient } from './gateway-client';

describe('createGatewayClient', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    resetDiscordJsMocks();
  });

  it('declares the gateway intents needed to read message embeds', () => {
    const discord = installDiscordJsMocks();

    expect(createGatewayClient()).toBe(discord.client);
    expect(Client).toHaveBeenCalledWith({
      intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.MessageContent,
      ],
    });
  });
});
