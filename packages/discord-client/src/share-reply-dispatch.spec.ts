import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { Mock } from 'vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

vi.mock('discord.js', async () =>
  (await import('./discord-js-mock.test-helpers.js')).discordJsModuleMock(),
);

import type { ButtonInteraction } from 'discord.js';

import { ALREADY_ANSWERED_REPLY } from './already-answered-reply';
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
import type { InteractionHandledListener } from './index';
import {
  DISCORD_BOT_TOKEN,
  DiscordClientService,
  MemberRoleAccessService,
} from './index';
import { InteractionReplyShapeService } from './interaction-reply-shape.service';
import { ReplyProgressService } from './reply-progress.service';
import {
  SHARE_BUTTON_CUSTOM_ID,
  ShareButtonService,
} from './share-button.service';
import { ShareReplyService } from './share-reply.service';

/**
 * The dispatcher's side of the share button: the click reaches
 * `ShareReplyService` ahead of any host handler, its refusal is sent as a new
 * private reply and its success, which the handler answers itself, sends nothing
 * more, and the click is recorded like any
 * other button. `ShareReplyService` is mocked; the reply-shaping chain is
 * pure and passed real.
 */
describe('DiscordClientService share button', () => {
  let service: DiscordClientService;
  let shareReply: MockProxy<ShareReplyService>;
  let listener: Mock<InteractionHandledListener>;
  let discord: DiscordJsMocks;

  const flush = () => new Promise((resolve) => setImmediate(resolve));

  function interactionHandler(): (interaction: unknown) => void {
    const call = discord.client.on.mock.calls.find(
      ([event]) => event === 'interactionCreate',
    );
    if (!call) throw new Error('interactionCreate handler not registered');
    return call[1] as (interaction: unknown) => void;
  }

  function shareClick(): Record<string, unknown> {
    return {
      isAutocomplete: () => false,
      isButton: () => true,
      isStringSelectMenu: () => false,
      isChatInputCommand: () => false,
      customId: SHARE_BUTTON_CUSTOM_ID,
      createdAt: new Date('2026-12-10T12:00:00.000Z'),
      user: { tag: 'spacejens#0001', id: 'u1', username: 'spacejens' },
      guildId: 'g1',
      guild: { name: 'The Pitch' },
      member: { nickname: 'Skitter' },
      channelId: 'c1',
      channel: { name: 'general' },
      deferred: false,
      replied: false,
      reply: vi.fn().mockResolvedValue(undefined),
      editReply: vi.fn().mockResolvedValue(undefined),
    };
  }

  beforeEach(async () => {
    discord = installDiscordJsMocks();
    discord.client.destroy.mockResolvedValue(undefined);
    shareReply = mock<ShareReplyService>();
    listener = vi.fn<InteractionHandledListener>().mockResolvedValue(undefined);
    for (const method of ['log', 'warn', 'error'] as const) {
      vi.spyOn(Logger.prototype, method).mockImplementation(() => undefined);
    }
    const moduleRef = await Test.createTestingModule({
      providers: [
        DiscordClientService,
        MemberRoleAccessService,
        HandledInteractionBuilderService,
        InteractionReplyShapeService,
        ShareButtonService,
        ChannelPostPermissionService,
        { provide: ShareReplyService, useValue: shareReply },
        { provide: AutoDeferralService, useValue: inTimeAutoDeferral() },
        {
          provide: CommandDeferralService,
          useValue: mock<CommandDeferralService>(),
        },
        {
          provide: ReplyProgressService,
          useValue: mock<ReplyProgressService>(),
        },
        { provide: DISCORD_BOT_TOKEN, useValue: 'my-token' },
        { provide: DISCORD_GATEWAY_CLIENT, useValue: discord.client },
        {
          provide: DiscordRestFactoryService,
          useValue: mock<DiscordRestFactoryService>(),
        },
        { provide: ErrorLogService, useValue: mock<ErrorLogService>() },
      ],
    }).compile();
    service = moduleRef.get(DiscordClientService);
    service.onModuleInit();
    service.registerInteractionHandledListener(listener);
  });

  afterEach(() => {
    resetDiscordJsMocks();
    vi.restoreAllMocks();
  });

  it('routes a share click to the share handler', async () => {
    shareReply.share.mockResolvedValue('nope');
    const interaction = shareClick();

    interactionHandler()(interaction);
    await flush();

    expect(shareReply.share).toHaveBeenCalledWith(interaction);
  });

  it('sends a refusal as a new private reply without a share button', async () => {
    shareReply.share.mockResolvedValue('nope');
    const interaction = shareClick();

    interactionHandler()(interaction);
    await flush();

    expect(interaction.reply).toHaveBeenCalledWith({
      content: 'nope',
      flags: 64,
    });
    expect(interaction.editReply).not.toHaveBeenCalled();
  });

  it('sends nothing further once the handler has answered the click itself, and still records it', async () => {
    const interaction = shareClick();
    shareReply.share.mockImplementation(() => {
      // Stands for the handler's `update()` having edited the message.
      interaction.replied = true;
      return Promise.resolve(ALREADY_ANSWERED_REPLY);
    });

    interactionHandler()(interaction);
    await flush();

    expect(interaction.reply).not.toHaveBeenCalled();
    expect(interaction.editReply).not.toHaveBeenCalled();
    expect(listener).toHaveBeenCalledWith(
      expect.objectContaining({ outcome: 'success' }),
    );
  });

  it('records the click as a button named by the reserved id, with no parameters', async () => {
    shareReply.share.mockResolvedValue('nope');

    interactionHandler()(shareClick());
    await flush();

    expect(listener).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'button',
        name: SHARE_BUTTON_CUSTOM_ID,
        parameters: [],
        outcome: 'success',
      }),
    );
  });

  it('wins over a host handler whose prefix also matches', async () => {
    const host = vi.fn().mockResolvedValue('host');
    service.registerButtonHandler('discord-client:', host);
    shareReply.share.mockResolvedValue('nope');

    interactionHandler()(shareClick());
    await flush();

    expect(shareReply.share).toHaveBeenCalled();
    expect(host).not.toHaveBeenCalled();
  });

  it('exposes the share handler to findButtonHandler', async () => {
    shareReply.share.mockResolvedValue('nope');
    const handler = service.findButtonHandler(SHARE_BUTTON_CUSTOM_ID);

    await expect(
      handler?.({
        customId: SHARE_BUTTON_CUSTOM_ID,
      } as unknown as ButtonInteraction),
    ).resolves.toBe('nope');
  });

  describe('a reply with all five action rows', () => {
    const ROW = { type: 1, components: [] };
    const fullReply = {
      content: 'deep dive',
      components: [ROW, ROW, ROW, ROW, ROW],
    };

    function interactionOf(
      kind: 'button' | 'command',
    ): Record<string, unknown> {
      return {
        ...shareClick(),
        isButton: () => kind === 'button',
        isChatInputCommand: () => kind === 'command',
        customId: 'deepdive:open',
        commandName: 'deepdive',
        options: { data: [] },
        memberPermissions: null,
      };
    }

    it('offers a share prompt after the reply to a button click', async () => {
      service.registerButtonHandler(
        'deepdive:',
        vi.fn().mockResolvedValue(fullReply),
      );
      const interaction = interactionOf('button');

      interactionHandler()(interaction);
      await flush();

      expect(interaction.reply).toHaveBeenCalledTimes(1);
      expect(shareReply.offerPrompt).toHaveBeenCalledWith(
        interaction,
        fullReply,
      );
    });

    it('offers a share prompt after the reply to a slash command', async () => {
      await service.registerCommands([
        {
          name: 'deepdive',
          description: 'Deep dive',
          execute: vi.fn().mockResolvedValue(fullReply),
        },
      ]);
      const interaction = interactionOf('command');

      interactionHandler()(interaction);
      await flush();

      expect(shareReply.offerPrompt).toHaveBeenCalledWith(
        interaction,
        fullReply,
      );
    });
  });
});
