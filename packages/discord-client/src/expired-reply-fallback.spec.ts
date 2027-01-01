import { ErrorLogService } from '@blood-bowl-tracker/logging';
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
  MockDiscordAPIError,
  resetDiscordJsMocks,
} from './discord-js-mock.test-helpers';
import { DiscordRestFactoryService } from './discord-rest-factory.service';
import { DISCORD_GATEWAY_CLIENT } from './gateway-client';
import { HandledInteractionBuilderService } from './handled-interaction-builder.service';
import type { SlashCommandDefinition } from './index';
import {
  ADMIN_COMMAND_ROLE_ID,
  DEBUG_COMMAND_ROLE_ID,
  DISCORD_BOT_TOKEN,
  DiscordClientService,
  MemberRoleAccessService,
} from './index';
import { InteractionReplyShapeService } from './interaction-reply-shape.service';
import { ReplyProgressService } from './reply-progress.service';
import { ShareButtonService } from './share-button.service';
import { ShareReplyService } from './share-reply.service';

const INVALID_WEBHOOK_TOKEN = 50027;
const UNKNOWN_WEBHOOK = 10015;

/**
 * A deferred command opting into `postToChannelWhenReplyExpires`: when
 * Discord no longer accepts an edit of the deferred reply, the dispatcher
 * hands the reply to `ReplyProgressService.postToChannel` (mocked here; its
 * own spec covers the channel message). The pure, dependency-free
 * `InteractionReplyShapeService`, `HandledInteractionBuilderService` and
 * `MemberRoleAccessService` are passed real.
 */
describe('DiscordClientService reply fallback once the interaction expired', () => {
  let service: DiscordClientService;
  let discord: DiscordJsMocks;
  let errorLog: MockProxy<ErrorLogService>;
  let replyProgress: MockProxy<ReplyProgressService>;

  const flush = () => new Promise((resolve) => setImmediate(resolve));

  function interactionHandler(): (interaction: unknown) => void {
    const call = discord.client.on.mock.calls.find(
      ([event]) => event === 'interactionCreate',
    );
    if (!call) throw new Error('interactionCreate handler not registered');
    return call[1] as (interaction: unknown) => void;
  }

  /** A slash-command interaction already deferred by the mocked deferral. */
  function commandInteraction(
    editReply: ReturnType<typeof vi.fn>,
  ): Record<string, unknown> {
    return {
      isAutocomplete: () => false,
      isButton: () => false,
      isStringSelectMenu: () => false,
      isChatInputCommand: () => true,
      commandName: 'slowstuff',
      createdAt: new Date('2026-12-06T12:00:00.000Z'),
      user: { tag: 'spacejens#0001', id: 'u1', username: 'spacejens' },
      guildId: 'g1',
      guild: { name: 'The Pitch' },
      member: { roles: [] },
      channelId: 'c1',
      channel: { name: 'general' },
      options: { data: [] },
      deferred: true,
      replied: false,
      reply: vi.fn().mockResolvedValue(undefined),
      editReply,
    };
  }

  async function register(
    optedIn: boolean,
    execute: SlashCommandDefinition['execute'],
  ): Promise<void> {
    await service.registerCommands([
      {
        name: 'slowstuff',
        description: 'Slow',
        deferEphemeral: true,
        ...(optedIn ? { postToChannelWhenReplyExpires: true } : {}),
        execute,
      },
    ]);
  }

  async function run(options: {
    optedIn: boolean;
    execute: SlashCommandDefinition['execute'];
    editReply: ReturnType<typeof vi.fn>;
  }): Promise<Record<string, unknown>> {
    await register(options.optedIn, options.execute);
    const interaction = commandInteraction(options.editReply);
    interactionHandler()(interaction);
    await flush();
    return interaction;
  }

  beforeEach(async () => {
    discord = installDiscordJsMocks();
    discord.client.destroy.mockResolvedValue(undefined);
    discord.client.application.commands.set.mockResolvedValue(undefined);
    errorLog = mock<ErrorLogService>();
    replyProgress = mock<ReplyProgressService>();
    replyProgress.postToChannel.mockResolvedValue(undefined);
    const moduleRef = await Test.createTestingModule({
      providers: [
        DiscordClientService,
        MemberRoleAccessService,
        InteractionReplyShapeService,
        ShareButtonService,
        ChannelPostPermissionService,
        { provide: AutoDeferralService, useValue: inTimeAutoDeferral() },
        {
          provide: CommandDeferralService,
          useValue: mock<CommandDeferralService>(),
        },
        { provide: ReplyProgressService, useValue: replyProgress },
        { provide: ShareReplyService, useValue: mock<ShareReplyService>() },
        HandledInteractionBuilderService,
        { provide: DISCORD_BOT_TOKEN, useValue: 'my-token' },
        { provide: DISCORD_GATEWAY_CLIENT, useValue: discord.client },
        {
          provide: DiscordRestFactoryService,
          useValue: mock<DiscordRestFactoryService>(),
        },
        { provide: DEBUG_COMMAND_ROLE_ID, useValue: undefined },
        { provide: ADMIN_COMMAND_ROLE_ID, useValue: undefined },
        { provide: ErrorLogService, useValue: errorLog },
      ],
    }).compile();
    service = moduleRef.get(DiscordClientService);
    service.onModuleInit();
  });

  afterEach(() => {
    resetDiscordJsMocks();
    vi.restoreAllMocks();
  });

  it('lets an opted-in command move its progress to the channel', async () => {
    await register(true, vi.fn());

    expect(replyProgress.allowChannelFallback).toHaveBeenCalledWith(
      'slowstuff',
    );
  });

  it('keeps the progress of a command that did not opt in in its reply', async () => {
    await register(false, vi.fn());

    expect(replyProgress.allowChannelFallback).not.toHaveBeenCalled();
  });

  it.each([
    ['an invalid webhook token', INVALID_WEBHOOK_TOKEN],
    ['an unknown webhook', UNKNOWN_WEBHOOK],
  ])(
    'hands the reply to the channel post when the edit fails with %s',
    async (_label, code) => {
      const reply = { embeds: [{ title: 'Imported' }], flags: 64 };
      const interaction = await run({
        optedIn: true,
        execute: vi.fn().mockResolvedValue(reply),
        editReply: vi.fn().mockRejectedValue(new MockDiscordAPIError(code)),
      });

      expect(replyProgress.postToChannel).toHaveBeenCalledWith(
        interaction,
        reply,
        'slowstuff',
      );
      expect(errorLog.logError).not.toHaveBeenCalled();
    },
  );

  it('still tries the private reply first, without its channel version', async () => {
    const editReply = vi
      .fn()
      .mockRejectedValue(new MockDiscordAPIError(INVALID_WEBHOOK_TOKEN));
    await run({
      optedIn: true,
      execute: vi.fn().mockResolvedValue({
        content: 'database password rejected',
        flags: 64,
        channelReply: 'It failed; see the server log.',
      }),
      editReply,
    });

    expect(editReply).toHaveBeenCalledWith(
      expect.objectContaining({ content: 'database password rejected' }),
    );
  });

  it('does not hand off when the edit fails for another reason', async () => {
    await run({
      optedIn: true,
      execute: vi.fn().mockResolvedValue('the answer'),
      editReply: vi.fn().mockRejectedValue(new MockDiscordAPIError(10008)),
    });

    expect(replyProgress.postToChannel).not.toHaveBeenCalled();
    expect(errorLog.logError).toHaveBeenCalledWith(
      expect.anything(),
      'Failed to handle /slowstuff command',
      expect.any(MockDiscordAPIError),
    );
  });

  it('does not hand off for a command that did not opt in', async () => {
    await run({
      optedIn: false,
      execute: vi.fn().mockResolvedValue('the answer'),
      editReply: vi
        .fn()
        .mockRejectedValue(new MockDiscordAPIError(INVALID_WEBHOOK_TOKEN)),
    });

    expect(replyProgress.postToChannel).not.toHaveBeenCalled();
  });

  it('hands off the failure reply when the command throws after the interaction expired', async () => {
    const interaction = await run({
      optedIn: true,
      execute: vi.fn().mockRejectedValue(new Error('boom')),
      editReply: vi
        .fn()
        .mockRejectedValue(new MockDiscordAPIError(INVALID_WEBHOOK_TOKEN)),
    });

    expect(replyProgress.postToChannel).toHaveBeenCalledWith(
      interaction,
      'I am badly hurt',
      'slowstuff',
    );
  });
});
