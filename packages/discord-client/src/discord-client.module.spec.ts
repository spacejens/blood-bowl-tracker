import { Test } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('discord.js', async () =>
  (await import('./discord-js-mock.test-helpers.js')).discordJsModuleMock(),
);

import { ChannelMessageService } from './channel-message.service';
import {
  installDiscordJsMocks,
  resetDiscordJsMocks,
} from './discord-js-mock.test-helpers';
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
});
