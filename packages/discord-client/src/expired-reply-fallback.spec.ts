import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Test } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

vi.mock('discord.js', async () =>
  (await import('./discord-js-mock.test-helpers.js')).discordJsModuleMock(),
);

import type { DiscordJsMocks } from './discord-js-mock.test-helpers';
import {
  installDiscordJsMocks,
  MockDiscordAPIError,
  resetDiscordJsMocks,
} from './discord-js-mock.test-helpers';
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

const INVALID_WEBHOOK_TOKEN = 50027;
const UNKNOWN_WEBHOOK = 10015;

/**
 * A deferred command opting into `postToChannelWhenReplyExpires`: when
 * Discord no longer accepts an edit of the deferred reply, the reply is posted
 * to the interaction's channel instead. The pure, dependency-free
 * `InteractionReplyShapeService`, `HandledInteractionBuilderService` and
 * `MemberRoleAccessService` are passed real.
 */
describe('DiscordClientService reply fallback once the interaction expired', () => {
  let service: DiscordClientService;
  let discord: DiscordJsMocks;
  let errorLog: MockProxy<ErrorLogService>;

  const flush = () => new Promise((resolve) => setImmediate(resolve));

  function interactionHandler(): (interaction: unknown) => void {
    const call = discord.client.on.mock.calls.find(
      ([event]) => event === 'interactionCreate',
    );
    if (!call) throw new Error('interactionCreate handler not registered');
    return call[1] as (interaction: unknown) => void;
  }

  /** A slash-command interaction whose `deferReply` marks it deferred. */
  function commandInteraction(
    editReply: ReturnType<typeof vi.fn>,
    channelId: string | null,
  ): Record<string, unknown> {
    const interaction: Record<string, unknown> = {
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
      channelId,
      channel: { name: 'general' },
      options: { data: [] },
      deferred: false,
      replied: false,
      reply: vi.fn().mockResolvedValue(undefined),
      deferReply: vi.fn().mockImplementation(() => {
        interaction.deferred = true;
        return Promise.resolve(undefined);
      }),
      editReply,
    };
    return interaction;
  }

  async function run(options: {
    optedIn: boolean;
    execute: SlashCommandDefinition['execute'];
    editReply: ReturnType<typeof vi.fn>;
    channelId?: string | null;
  }): Promise<void> {
    await service.registerCommands([
      {
        name: 'slowstuff',
        description: 'Slow',
        deferEphemeral: true,
        ...(options.optedIn ? { postToChannelWhenReplyExpires: true } : {}),
        execute: options.execute,
      },
    ]);
    interactionHandler()(
      commandInteraction(
        options.editReply,
        options.channelId === undefined ? 'c1' : options.channelId,
      ),
    );
    await flush();
  }

  beforeEach(async () => {
    discord = installDiscordJsMocks();
    discord.client.destroy.mockResolvedValue(undefined);
    discord.client.application.commands.set.mockResolvedValue(undefined);
    discord.client.channels.fetch.mockResolvedValue(discord.channel);
    discord.channel.isSendable.mockReturnValue(true);
    discord.channel.send.mockResolvedValue(undefined);
    errorLog = mock<ErrorLogService>();
    const moduleRef = await Test.createTestingModule({
      providers: [
        DiscordClientService,
        MemberRoleAccessService,
        InteractionReplyShapeService,
        HandledInteractionBuilderService,
        { provide: DISCORD_BOT_TOKEN, useValue: 'my-token' },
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
  });

  it.each([
    ['an invalid webhook token', INVALID_WEBHOOK_TOKEN],
    ['an unknown webhook', UNKNOWN_WEBHOOK],
  ])(
    'posts the reply to the channel, mentioning the user, when the edit fails with %s',
    async (_label, code) => {
      const embeds = [{ title: 'Imported' }];
      await run({
        optedIn: true,
        execute: vi.fn().mockResolvedValue({ embeds, flags: 64 }),
        editReply: vi.fn().mockRejectedValue(new MockDiscordAPIError(code)),
      });

      expect(discord.client.channels.fetch).toHaveBeenCalledWith('c1');
      expect(discord.channel.send).toHaveBeenCalledWith({
        content: '<@u1>',
        embeds,
        components: undefined,
        allowedMentions: { users: ['u1'] },
      });
      expect(errorLog.logError).not.toHaveBeenCalled();
    },
  );

  it('prefixes a plain-text reply with the mention', async () => {
    await run({
      optedIn: true,
      execute: vi.fn().mockResolvedValue('the answer'),
      editReply: vi
        .fn()
        .mockRejectedValue(new MockDiscordAPIError(INVALID_WEBHOOK_TOKEN)),
    });

    expect(discord.channel.send).toHaveBeenCalledWith(
      expect.objectContaining({ content: '<@u1> the answer' }),
    );
  });

  it('posts nothing to the channel when the edit fails for another reason', async () => {
    await run({
      optedIn: true,
      execute: vi.fn().mockResolvedValue('the answer'),
      editReply: vi.fn().mockRejectedValue(new MockDiscordAPIError(10008)),
    });

    expect(discord.channel.send).not.toHaveBeenCalled();
    expect(errorLog.logError).toHaveBeenCalledWith(
      expect.anything(),
      'Failed to handle /slowstuff command',
      expect.any(MockDiscordAPIError),
    );
  });

  it('posts nothing to the channel for a command that did not opt in', async () => {
    await run({
      optedIn: false,
      execute: vi.fn().mockResolvedValue('the answer'),
      editReply: vi
        .fn()
        .mockRejectedValue(new MockDiscordAPIError(INVALID_WEBHOOK_TOKEN)),
    });

    expect(discord.channel.send).not.toHaveBeenCalled();
  });

  it('logs, without throwing, when the channel post fails too', async () => {
    const sendError = new Error('Missing Access');
    discord.channel.send.mockRejectedValue(sendError);

    await run({
      optedIn: true,
      execute: vi.fn().mockResolvedValue('the answer'),
      editReply: vi
        .fn()
        .mockRejectedValue(new MockDiscordAPIError(INVALID_WEBHOOK_TOKEN)),
    });

    expect(errorLog.logError).toHaveBeenCalledWith(
      expect.anything(),
      'Failed to post the /slowstuff reply to its channel',
      sendError,
    );
    expect(errorLog.logError).toHaveBeenCalledTimes(1);
  });

  it('logs, without throwing, when the interaction has no channel to post to', async () => {
    discord.client.channels.fetch.mockResolvedValue(null);

    await run({
      optedIn: true,
      execute: vi.fn().mockResolvedValue('the answer'),
      editReply: vi
        .fn()
        .mockRejectedValue(new MockDiscordAPIError(INVALID_WEBHOOK_TOKEN)),
      channelId: null,
    });

    expect(discord.channel.send).not.toHaveBeenCalled();
    expect(errorLog.logError).toHaveBeenCalledWith(
      expect.anything(),
      'Failed to post the /slowstuff reply to its channel',
      new Error('Discord channel not found: '),
    );
  });

  it('posts the failure reply to the channel when the command throws after the interaction expired', async () => {
    await run({
      optedIn: true,
      execute: vi.fn().mockRejectedValue(new Error('boom')),
      editReply: vi
        .fn()
        .mockRejectedValue(new MockDiscordAPIError(INVALID_WEBHOOK_TOKEN)),
    });

    expect(discord.channel.send).toHaveBeenCalledWith(
      expect.objectContaining({ content: '<@u1> I am badly hurt' }),
    );
  });
});
