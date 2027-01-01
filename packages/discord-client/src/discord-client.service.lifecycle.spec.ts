import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

vi.mock('discord.js', async () =>
  (await import('./discord-js-mock.test-helpers.js')).discordJsModuleMock(),
);

import { AutoDeferralService } from './auto-deferral.service';
import { inTimeAutoDeferral } from './auto-deferral.test-helpers';
import { ChannelPostPermissionService } from './channel-post-permission.service';
import { CommandDeferralService } from './command-deferral.service';
import type { DiscordJsMocks } from './discord-js-mock.test-helpers';
import {
  installDiscordJsMocks,
  resetDiscordJsMocks,
} from './discord-js-mock.test-helpers';
import { DiscordRestFactoryService } from './discord-rest-factory.service';
import { DISCORD_GATEWAY_CLIENT } from './gateway-client';
import { HandledInteractionBuilderService } from './handled-interaction-builder.service';
import {
  DISCORD_BOT_TOKEN,
  DiscordClientService,
  MemberRoleAccessService,
} from './index';
import { InteractionReplyShapeService } from './interaction-reply-shape.service';
import { ReplyProgressService } from './reply-progress.service';
import { ShareButtonService } from './share-button.service';
import { ShareReplyService } from './share-reply.service';

describe('DiscordClientService connect teardown and handler failure logging', () => {
  let service: DiscordClientService;
  let discord: DiscordJsMocks;
  let errorLog: MockProxy<ErrorLogService>;

  const flush = () => new Promise((resolve) => setImmediate(resolve));

  function registeredHandler(event: string): (payload: unknown) => void {
    const call = discord.client.on.mock.calls.find(([name]) => name === event);
    if (!call) throw new Error(`${event} handler not registered`);
    return call[1] as (payload: unknown) => void;
  }

  function interactionLike(overrides: Record<string, unknown>): unknown {
    return {
      isAutocomplete: () => false,
      isButton: () => false,
      isStringSelectMenu: () => false,
      isChatInputCommand: () => false,
      user: { tag: 'spacejens#0001', id: '111' },
      channelId: '222',
      ...overrides,
    };
  }

  beforeEach(async () => {
    vi.clearAllMocks();
    errorLog = mock<ErrorLogService>();
    discord = installDiscordJsMocks();
    discord.client.login.mockResolvedValue('my-token');
    discord.client.destroy.mockResolvedValue(undefined);
    const moduleRef = await Test.createTestingModule({
      providers: [
        DiscordClientService,
        MemberRoleAccessService,
        { provide: DISCORD_BOT_TOKEN, useValue: 'my-token' },
        { provide: DISCORD_GATEWAY_CLIENT, useValue: discord.client },
        {
          provide: DiscordRestFactoryService,
          useValue: mock<DiscordRestFactoryService>(),
        },
        HandledInteractionBuilderService,
        InteractionReplyShapeService,
        ShareButtonService,
        ChannelPostPermissionService,
        { provide: AutoDeferralService, useValue: inTimeAutoDeferral() },
        {
          provide: CommandDeferralService,
          useValue: mock<CommandDeferralService>(),
        },
        {
          provide: ReplyProgressService,
          useValue: mock<ReplyProgressService>(),
        },
        { provide: ShareReplyService, useValue: mock<ShareReplyService>() },
        { provide: ErrorLogService, useValue: errorLog },
      ],
    }).compile();
    service = moduleRef.get(DiscordClientService);
  });

  afterEach(() => {
    vi.useRealTimers();
    resetDiscordJsMocks();
  });

  it('cancels the ready timeout once the client is ready', async () => {
    vi.useFakeTimers();
    let readyHandler: (() => void) | undefined;
    discord.client.once.mockImplementation((event: string, cb: () => void) => {
      if (event === 'ready') readyHandler = cb;
      return discord.client;
    });
    const connecting = service.connect();
    readyHandler?.();
    await connecting;

    await vi.advanceTimersByTimeAsync(60_000);

    expect(discord.client.destroy).not.toHaveBeenCalled();
    expect(discord.client.off).not.toHaveBeenCalled();
  });

  it('tears down the ready listener and timeout when login fails', async () => {
    vi.useFakeTimers();
    let readyHandler: (() => void) | undefined;
    discord.client.once.mockImplementation((event: string, cb: () => void) => {
      if (event === 'ready') readyHandler = cb;
      return discord.client;
    });
    discord.client.login.mockRejectedValue(new Error('Invalid token'));

    await expect(service.connect()).rejects.toThrow('Invalid token');
    await vi.advanceTimersByTimeAsync(60_000);

    expect(discord.client.off).toHaveBeenCalledTimes(1);
    expect(discord.client.off).toHaveBeenCalledWith('ready', readyHandler);
    expect(discord.client.destroy).not.toHaveBeenCalled();
  });

  it('logs when dispatching message handlers itself fails', async () => {
    const boom = new Error('boom');
    const dispatchFailure = new Error('logging failed');
    service.registerMessageHandler(vi.fn().mockRejectedValue(boom));
    errorLog.logError.mockImplementationOnce(() => {
      throw dispatchFailure;
    });
    service.onModuleInit();

    registeredHandler('messageCreate')({ id: 'm3', channelId: 'c1' });
    await flush();

    expect(errorLog.logError).toHaveBeenCalledWith(
      expect.any(Logger),
      'Unexpected error dispatching message handlers for message m3 in channel c1',
      dispatchFailure,
    );
  });

  it('lists every chosen select menu value in the handled log', async () => {
    const logSpy = vi
      .spyOn(Logger.prototype, 'log')
      .mockImplementation(() => undefined);
    service.onModuleInit();
    service.registerSelectMenuHandler(
      'deepdive:era:',
      vi.fn().mockResolvedValue('era details'),
    );

    registeredHandler('interactionCreate')(
      interactionLike({
        isStringSelectMenu: () => true,
        customId: 'deepdive:era:menu:0',
        values: ['7', '8'],
        channel: { name: 'general' },
        reply: vi.fn().mockResolvedValue(undefined),
      }),
    );
    await flush();

    expect(logSpy).toHaveBeenCalledWith(
      'Handled select menu deepdive:era:menu:0 (7, 8) from spacejens#0001 (111) in general (222)',
    );
  });

  it('logs when the failure reply for a failed button handler cannot be sent', async () => {
    service.onModuleInit();
    service.registerButtonHandler(
      'deepdive:era:',
      vi.fn().mockRejectedValue(new Error('boom')),
    );
    const replyError = new Error('interaction expired');

    registeredHandler('interactionCreate')(
      interactionLike({
        isButton: () => true,
        customId: 'deepdive:era:1',
        channel: { name: 'general' },
        reply: vi.fn().mockRejectedValue(replyError),
      }),
    );

    await vi.waitFor(() => {
      expect(errorLog.logError).toHaveBeenCalledWith(
        expect.any(Logger),
        'Failed to send failure reply for button deepdive:era:1',
        replyError,
      );
    });
  });

  it('names the component in an unhandled interaction error', async () => {
    service.onModuleInit();

    registeredHandler('interactionCreate')(
      interactionLike({
        id: 'i2',
        customId: 'deepdive:era:1',
        isAutocomplete: () => {
          throw new Error('malformed interaction');
        },
      }),
    );
    await flush();

    expect(errorLog.logError).toHaveBeenCalledWith(
      expect.any(Logger),
      'Unhandled error in interaction i2 (deepdive:era:1) in channel 222',
      expect.objectContaining({ message: 'malformed interaction' }),
    );
  });

  it('names an unknown channel in an unhandled interaction error', async () => {
    service.onModuleInit();

    registeredHandler('interactionCreate')(
      interactionLike({
        id: 'i3',
        customId: 'deepdive:era:1',
        channelId: null,
        isAutocomplete: () => {
          throw new Error('malformed interaction');
        },
      }),
    );
    await flush();

    expect(errorLog.logError).toHaveBeenCalledWith(
      expect.any(Logger),
      'Unhandled error in interaction i3 (deepdive:era:1) in channel unknown',
      expect.objectContaining({ message: 'malformed interaction' }),
    );
  });

  it('logs "unknown channel" when the interaction channel has no name', async () => {
    const logSpy = vi
      .spyOn(Logger.prototype, 'log')
      .mockImplementation(() => undefined);
    service.onModuleInit();
    service.registerButtonHandler(
      'deepdive:era:',
      vi.fn().mockResolvedValue('era details'),
    );

    registeredHandler('interactionCreate')(
      interactionLike({
        isButton: () => true,
        customId: 'deepdive:era:1',
        channel: { name: null },
        reply: vi.fn().mockResolvedValue(undefined),
      }),
    );
    await flush();

    expect(logSpy).toHaveBeenCalledWith(
      'Handled button deepdive:era:1 from spacejens#0001 (111) in unknown channel (222)',
    );
  });
});
