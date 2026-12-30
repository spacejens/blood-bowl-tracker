import { Test } from '@nestjs/testing';
import { PermissionFlagsBits } from 'discord.js';
import { beforeEach, describe, expect, it } from 'vitest';
import { mock, type MockProxy } from 'vitest-mock-extended';

import { ConfiguredChannelCheckService } from '../configured-channel-check.service';
import { DiscordBotConfigService } from '../discord-bot-config.service';
import {
  NOMINATIONS_CHANNEL_PERMISSIONS,
  NominationsChannelCheckService,
} from './nominations-channel-check.service';

describe('NominationsChannelCheckService', () => {
  let config: MockProxy<DiscordBotConfigService>;
  let channelCheck: MockProxy<ConfiguredChannelCheckService>;
  let service: NominationsChannelCheckService;

  beforeEach(async () => {
    config = mock<DiscordBotConfigService>();
    channelCheck = mock<ConfiguredChannelCheckService>();
    channelCheck.check.mockResolvedValue(undefined);

    const moduleRef = await Test.createTestingModule({
      providers: [
        NominationsChannelCheckService,
        { provide: DiscordBotConfigService, useValue: config },
        { provide: ConfiguredChannelCheckService, useValue: channelCheck },
      ],
    }).compile();
    service = moduleRef.get(NominationsChannelCheckService);
  });

  it('requires the documented permissions per kind of channel', () => {
    expect(NOMINATIONS_CHANNEL_PERMISSIONS).toEqual({
      messages: [
        { flag: PermissionFlagsBits.ViewChannel, name: 'View Channel' },
        { flag: PermissionFlagsBits.SendMessages, name: 'Send Messages' },
      ],
      posts: [
        { flag: PermissionFlagsBits.ViewChannel, name: 'View Channel' },
        { flag: PermissionFlagsBits.SendMessages, name: 'Create Posts' },
        {
          flag: PermissionFlagsBits.SendMessagesInThreads,
          name: 'Send Messages in Posts',
        },
        { flag: PermissionFlagsBits.ManageThreads, name: 'Manage Threads' },
      ],
    });
  });

  it.each(['123', undefined])(
    'hands over the configured channel (%s)',
    async (channelId) => {
      config.getNominationsDiscordChannelId.mockReturnValue(channelId);

      await service.check();

      expect(channelCheck.check.mock.calls).toEqual([
        [
          {
            setting: 'NOMINATIONS_DISCORD_CHANNEL_ID',
            label: 'nominations channel',
            getChannelId: expect.any(Function) as unknown,
            permissions: NOMINATIONS_CHANNEL_PERMISSIONS,
          },
        ],
      ]);
      expect(channelCheck.check.mock.calls[0]?.[0].getChannelId()).toBe(
        channelId,
      );
    },
  );
});
