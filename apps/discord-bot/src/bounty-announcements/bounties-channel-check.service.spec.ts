import {
  ChannelSetupCheckService,
  type ChannelSetupResult,
} from '@blood-bowl-tracker/discord-client';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Test } from '@nestjs/testing';
import { PermissionFlagsBits } from 'discord.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mock, type MockProxy } from 'vitest-mock-extended';

import { DiscordBotConfigService } from '../discord-bot-config.service';
import { StartupNotifierService } from '../startup-notifier.service';
import {
  BOUNTIES_CHANNEL_PERMISSIONS,
  BountiesChannelCheckService,
} from './bounties-channel-check.service';

describe('BountiesChannelCheckService', () => {
  let config: MockProxy<DiscordBotConfigService>;
  let channelSetupCheck: MockProxy<ChannelSetupCheckService>;
  let startupNotifier: MockProxy<StartupNotifierService>;
  let errorLog: MockProxy<ErrorLogService>;
  let service: BountiesChannelCheckService;

  beforeEach(async () => {
    config = mock<DiscordBotConfigService>();
    config.getBountiesDiscordChannelId.mockReturnValue('123');
    channelSetupCheck = mock<ChannelSetupCheckService>();
    channelSetupCheck.check.mockResolvedValue({
      status: 'ok',
      type: 'text channel',
    });
    startupNotifier = mock<StartupNotifierService>();
    startupNotifier.postConfigurationProblem.mockResolvedValue(undefined);
    errorLog = mock<ErrorLogService>();

    const moduleRef = await Test.createTestingModule({
      providers: [
        BountiesChannelCheckService,
        { provide: DiscordBotConfigService, useValue: config },
        { provide: ChannelSetupCheckService, useValue: channelSetupCheck },
        { provide: StartupNotifierService, useValue: startupNotifier },
        { provide: ErrorLogService, useValue: errorLog },
      ],
    }).compile();
    service = moduleRef.get(BountiesChannelCheckService);
  });

  function spyLogger() {
    return {
      log: vi
        .spyOn(service['logger'], 'log')
        .mockImplementation(() => undefined),
      error: vi
        .spyOn(service['logger'], 'error')
        .mockImplementation(() => undefined),
    };
  }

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

  it('checks nothing and says nothing when no bounties channel is configured', async () => {
    config.getBountiesDiscordChannelId.mockReturnValue(undefined);
    const logger = spyLogger();

    await service.check();

    expect(channelSetupCheck.check).not.toHaveBeenCalled();
    expect(startupNotifier.postConfigurationProblem).not.toHaveBeenCalled();
    expect(logger.log).not.toHaveBeenCalled();
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('logs one info line for a correctly set up channel', async () => {
    const logger = spyLogger();

    await service.check();

    expect(channelSetupCheck.check).toHaveBeenCalledWith(
      '123',
      BOUNTIES_CHANNEL_PERMISSIONS,
    );
    expect(logger.log.mock.calls).toEqual([
      ['Bounties channel 123 is set up correctly (text channel)'],
    ]);
    expect(logger.error).not.toHaveBeenCalled();
    expect(startupNotifier.postConfigurationProblem).not.toHaveBeenCalled();
  });

  it.each<[string, ChannelSetupResult, string]>([
    [
      'a missing channel',
      { status: 'not-found' },
      'channel 123 cannot be found, or the bot cannot see it. Check the channel id, and give the bot View Channel there.',
    ],
    [
      'an unsupported channel type',
      { status: 'unsupported-type', type: 'voice channel' },
      'channel 123 is a voice channel. Use a text, announcement, forum or media channel.',
    ],
    [
      'an unsupported channel type without its own label',
      { status: 'unsupported-type', type: 'channel of unknown type 5' },
      'channel 123 is a channel of unknown type 5. Use a text, announcement, forum or media channel.',
    ],
    [
      'missing permissions',
      {
        status: 'missing-permissions',
        type: 'forum channel',
        missing: ['Attach Files', 'Manage Threads'],
      },
      'channel 123 (forum channel) lacks permissions the bot needs: Attach Files, Manage Threads. Grant them to the bot in that channel.',
    ],
  ])('logs and posts %s', async (_name, result, detail) => {
    channelSetupCheck.check.mockResolvedValue(result);
    const logger = spyLogger();

    await service.check();

    expect(logger.error.mock.calls).toEqual([
      [`Configuration problem with BOUNTIES_DISCORD_CHANNEL_ID: ${detail}`],
    ]);
    expect(startupNotifier.postConfigurationProblem.mock.calls).toEqual([
      ['BOUNTIES_DISCORD_CHANNEL_ID', detail],
    ]);
  });

  it('logs and swallows a failure of the check itself', async () => {
    const error = new Error('socket hang up');
    channelSetupCheck.check.mockRejectedValue(error);

    await expect(service.check()).resolves.toBeUndefined();

    expect(errorLog.logError).toHaveBeenCalledWith(
      service['logger'],
      'Failed to check bounties channel 123',
      error,
    );
    expect(startupNotifier.postConfigurationProblem).not.toHaveBeenCalled();
  });

  it('logs and swallows a failure to post the problem', async () => {
    channelSetupCheck.check.mockResolvedValue({ status: 'not-found' });
    const error = new Error('gateway down');
    startupNotifier.postConfigurationProblem.mockRejectedValue(error);
    spyLogger();

    await expect(service.check()).resolves.toBeUndefined();

    expect(errorLog.logError).toHaveBeenCalledWith(
      service['logger'],
      'Failed to post the bounties channel problem to the startup channel',
      error,
    );
  });

  it('logs and swallows a configuration lookup that throws', async () => {
    const error = new Error('config broken');
    config.getBountiesDiscordChannelId.mockImplementation(() => {
      throw error;
    });

    await expect(service.check()).resolves.toBeUndefined();

    expect(errorLog.logError).toHaveBeenCalledWith(
      service['logger'],
      'Failed to check the bounties channel',
      error,
    );
  });
});
