import { Test } from '@nestjs/testing';
import { PermissionFlagsBits } from 'discord.js';
import { beforeEach, describe, expect, it } from 'vitest';
import { mock, type MockProxy } from 'vitest-mock-extended';

import { ConfiguredChannelCheckService } from '../configured-channel-check.service';
import { DiscordBotConfigService } from '../discord-bot-config.service';
import {
  BOUNTIES_CHANNEL_PERMISSIONS,
  BountiesChannelCheckService,
} from './bounties-channel-check.service';

describe('BountiesChannelCheckService', () => {
  let config: MockProxy<DiscordBotConfigService>;
  let channelCheck: MockProxy<ConfiguredChannelCheckService>;
  let service: BountiesChannelCheckService;

  beforeEach(async () => {
    config = mock<DiscordBotConfigService>();
    channelCheck = mock<ConfiguredChannelCheckService>();
    channelCheck.check.mockResolvedValue(undefined);

    const moduleRef = await Test.createTestingModule({
      providers: [
        BountiesChannelCheckService,
        { provide: DiscordBotConfigService, useValue: config },
        { provide: ConfiguredChannelCheckService, useValue: channelCheck },
      ],
    }).compile();
    service = moduleRef.get(BountiesChannelCheckService);
  });

  it('requires the documented permissions per kind of channel', () => {
    expect(BOUNTIES_CHANNEL_PERMISSIONS).toEqual({
      messages: [
        { flag: PermissionFlagsBits.ViewChannel, name: 'View Channel' },
        { flag: PermissionFlagsBits.SendMessages, name: 'Send Messages' },
        { flag: PermissionFlagsBits.AttachFiles, name: 'Attach Files' },
        {
          flag: PermissionFlagsBits.ReadMessageHistory,
          name: 'Read Message History',
        },
      ],
      posts: [
        { flag: PermissionFlagsBits.ViewChannel, name: 'View Channel' },
        { flag: PermissionFlagsBits.SendMessages, name: 'Create Posts' },
        { flag: PermissionFlagsBits.AttachFiles, name: 'Attach Files' },
        {
          flag: PermissionFlagsBits.ReadMessageHistory,
          name: 'Read Message History',
        },
        { flag: PermissionFlagsBits.ManageThreads, name: 'Manage Threads' },
      ],
    });
  });

  it.each(['123', undefined])(
    'hands over the configured channel (%s)',
    async (channelId) => {
      config.getBountiesDiscordChannelId.mockReturnValue(channelId);

      await service.check();

      expect(channelCheck.check.mock.calls).toEqual([
        [
          {
            setting: 'BOUNTIES_DISCORD_CHANNEL_ID',
            label: 'bounties channel',
            getChannelId: expect.any(Function) as unknown,
            permissions: BOUNTIES_CHANNEL_PERMISSIONS,
          },
        ],
      ]);
      expect(channelCheck.check.mock.calls[0]?.[0].getChannelId()).toBe(
        channelId,
      );
    },
  );
});
