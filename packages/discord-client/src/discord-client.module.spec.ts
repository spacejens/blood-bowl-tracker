import { Test } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('discord.js', async () =>
  (await import('./discord-js-mock.test-helpers.js')).discordJsModuleMock(),
);

import { ChannelMessageService } from './channel-message.service';
import { ChannelSetupCheckService } from './channel-setup-check.service';
import {
  installDiscordJsMocks,
  resetDiscordJsMocks,
} from './discord-js-mock.test-helpers';
import { DISCORD_GATEWAY_CLIENT } from './gateway-client';
import { DiscordClientModule } from './index';

describe('DiscordClientModule', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    installDiscordJsMocks();
  });

  afterEach(() => {
    resetDiscordJsMocks();
  });

  it.each([
    ['forRoot', () => DiscordClientModule.forRoot({ token: 'tkn' })],
    [
      'forRootAsync',
      () => DiscordClientModule.forRootAsync({ useFactory: () => 'tkn' }),
    ],
  ])('provides ChannelMessageService via %s', async (_name, module) => {
    const moduleRef = await Test.createTestingModule({
      imports: [module()],
    }).compile();

    expect(moduleRef.get(ChannelMessageService)).toBeInstanceOf(
      ChannelMessageService,
    );
  });

  it.each([
    ['forRoot', () => DiscordClientModule.forRoot({ token: 'tkn' })],
    [
      'forRootAsync',
      () => DiscordClientModule.forRootAsync({ useFactory: () => 'tkn' }),
    ],
  ])('provides ChannelSetupCheckService via %s', async (_name, module) => {
    const moduleRef = await Test.createTestingModule({
      imports: [module()],
    }).compile();

    expect(moduleRef.get(ChannelSetupCheckService)).toBeInstanceOf(
      ChannelSetupCheckService,
    );
  });

  it.each([
    ['forRoot', () => DiscordClientModule.forRoot({ token: 'tkn' })],
    [
      'forRootAsync',
      () => DiscordClientModule.forRootAsync({ useFactory: () => 'tkn' }),
    ],
  ])('provides the gateway client via %s', async (_name, module) => {
    const discord = installDiscordJsMocks();
    const moduleRef = await Test.createTestingModule({
      imports: [module()],
    }).compile();

    expect(moduleRef.get(DISCORD_GATEWAY_CLIENT, { strict: false })).toBe(
      discord.client,
    );
  });
});
