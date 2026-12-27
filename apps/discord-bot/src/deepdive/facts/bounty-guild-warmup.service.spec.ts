import { ChannelMessageService } from '@blood-bowl-tracker/discord-client';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { DiscordBotConfigService } from '../../discord-bot-config.service';
import { BountyGuildWarmupService } from './bounty-guild-warmup.service';

describe('BountyGuildWarmupService', () => {
  let service: BountyGuildWarmupService;
  let config: MockProxy<DiscordBotConfigService>;
  let channelMessages: MockProxy<ChannelMessageService>;
  let errorLog: MockProxy<ErrorLogService>;

  beforeEach(async () => {
    config = mock<DiscordBotConfigService>();
    channelMessages = mock<ChannelMessageService>();
    errorLog = mock<ErrorLogService>();
    const moduleRef = await Test.createTestingModule({
      providers: [
        BountyGuildWarmupService,
        { provide: DiscordBotConfigService, useValue: config },
        { provide: ChannelMessageService, useValue: channelMessages },
        { provide: ErrorLogService, useValue: errorLog },
      ],
    }).compile();
    service = moduleRef.get(BountyGuildWarmupService);
  });

  it('starts the lookup when the application has started, without waiting for it', () => {
    config.getBountiesDiscordChannelId.mockReturnValue('channel-1');
    channelMessages.findGuildId.mockReturnValue(new Promise(() => undefined));

    const bootstrap = vi.spyOn(service, 'onApplicationBootstrap');

    service.onApplicationBootstrap();
    expect(bootstrap).toHaveReturnedWith(undefined);

    expect(channelMessages.findGuildId).toHaveBeenCalledExactlyOnceWith(
      'channel-1',
    );
  });

  it('asks for the bounties channel guild', async () => {
    config.getBountiesDiscordChannelId.mockReturnValue('channel-1');
    channelMessages.findGuildId.mockResolvedValue('guild-1');

    await service.warm();

    expect(channelMessages.findGuildId).toHaveBeenCalledExactlyOnceWith(
      'channel-1',
    );
    expect(errorLog.logError).not.toHaveBeenCalled();
  });

  it('asks nothing when no bounties channel is configured', async () => {
    config.getBountiesDiscordChannelId.mockReturnValue(undefined);

    await service.warm();

    expect(channelMessages.findGuildId).not.toHaveBeenCalled();
  });

  it('logs and carries on when the lookup fails, so startup is never held back', async () => {
    config.getBountiesDiscordChannelId.mockReturnValue('channel-1');
    const failure = new Error('Discord is down');
    channelMessages.findGuildId.mockRejectedValue(failure);

    await expect(service.warm()).resolves.toBeUndefined();

    expect(errorLog.logError).toHaveBeenCalledExactlyOnceWith(
      expect.anything(),
      expect.stringContaining('channel-1'),
      failure,
    );
  });
});
