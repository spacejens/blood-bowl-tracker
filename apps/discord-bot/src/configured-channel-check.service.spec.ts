import {
  ChannelSetupCheckService,
  type ChannelSetupResult,
} from '@blood-bowl-tracker/discord-client';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Test } from '@nestjs/testing';
import { PermissionFlagsBits } from 'discord.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mock, type MockProxy } from 'vitest-mock-extended';

import type { ConfiguredChannel } from './configured-channel-check.service';
import { ConfiguredChannelCheckService } from './configured-channel-check.service';
import { StartupNotifierService } from './startup-notifier.service';

const channel: ConfiguredChannel = {
  setting: 'TEST_DISCORD_CHANNEL_ID',
  label: 'test channel',
  getChannelId: () => '123',
  permissions: {
    messages: [{ flag: PermissionFlagsBits.ViewChannel, name: 'View Channel' }],
    posts: [{ flag: PermissionFlagsBits.SendMessages, name: 'Create Posts' }],
  },
};

describe('ConfiguredChannelCheckService', () => {
  let channelSetupCheck: MockProxy<ChannelSetupCheckService>;
  let startupNotifier: MockProxy<StartupNotifierService>;
  let errorLog: MockProxy<ErrorLogService>;
  let service: ConfiguredChannelCheckService;

  beforeEach(async () => {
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
        ConfiguredChannelCheckService,
        { provide: ChannelSetupCheckService, useValue: channelSetupCheck },
        { provide: StartupNotifierService, useValue: startupNotifier },
        { provide: ErrorLogService, useValue: errorLog },
      ],
    }).compile();
    service = moduleRef.get(ConfiguredChannelCheckService);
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

  it('checks nothing and says nothing when no channel is configured', async () => {
    const logger = spyLogger();

    await service.check({ ...channel, getChannelId: () => undefined });

    expect(channelSetupCheck.check).not.toHaveBeenCalled();
    expect(startupNotifier.postConfigurationProblem).not.toHaveBeenCalled();
    expect(logger.log).not.toHaveBeenCalled();
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('logs and swallows a setting that cannot be read', async () => {
    const error = new Error('bad setting');

    await expect(
      service.check({
        ...channel,
        getChannelId: () => {
          throw error;
        },
      }),
    ).resolves.toBeUndefined();

    expect(errorLog.logError).toHaveBeenCalledWith(
      service['logger'],
      'Failed to check the test channel',
      error,
    );
    expect(channelSetupCheck.check).not.toHaveBeenCalled();
  });

  it('logs one info line for a correctly set up channel', async () => {
    const logger = spyLogger();

    await service.check(channel);

    expect(channelSetupCheck.check).toHaveBeenCalledWith(
      '123',
      channel.permissions,
    );
    expect(logger.log.mock.calls).toEqual([
      ['The test channel 123 is set up correctly (text channel)'],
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
      'missing permissions',
      {
        status: 'missing-permissions',
        type: 'forum channel',
        missing: ['Create Posts', 'Manage Threads'],
      },
      'channel 123 (forum channel) lacks permissions the bot needs: Create Posts, Manage Threads. Grant them to the bot in that channel.',
    ],
  ])('logs and posts %s', async (_name, result, detail) => {
    channelSetupCheck.check.mockResolvedValue(result);
    const logger = spyLogger();

    await service.check(channel);

    expect(logger.error.mock.calls).toEqual([
      [`Configuration problem with TEST_DISCORD_CHANNEL_ID: ${detail}`],
    ]);
    expect(startupNotifier.postConfigurationProblem.mock.calls).toEqual([
      ['TEST_DISCORD_CHANNEL_ID', detail],
    ]);
  });

  it('logs and swallows a failure of the check itself', async () => {
    const error = new Error('socket hang up');
    channelSetupCheck.check.mockRejectedValue(error);

    await expect(service.check(channel)).resolves.toBeUndefined();

    expect(errorLog.logError).toHaveBeenCalledWith(
      service['logger'],
      'Failed to check the test channel 123',
      error,
    );
    expect(startupNotifier.postConfigurationProblem).not.toHaveBeenCalled();
  });

  it('logs and swallows a failure to post the problem', async () => {
    channelSetupCheck.check.mockResolvedValue({ status: 'not-found' });
    const error = new Error('gateway down');
    startupNotifier.postConfigurationProblem.mockRejectedValue(error);
    spyLogger();

    await expect(service.check(channel)).resolves.toBeUndefined();

    expect(errorLog.logError).toHaveBeenCalledWith(
      service['logger'],
      'Failed to post the test channel problem to the debug channel',
      error,
    );
  });
});
