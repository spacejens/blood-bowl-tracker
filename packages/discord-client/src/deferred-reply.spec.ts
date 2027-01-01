import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import type { Mock } from 'vitest';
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
import type { InteractionHandledListener } from './index';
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
import { EXPECTED_SHARE_ROW } from './share-button.test-helpers';
import { ShareReplyService } from './share-reply.service';

const OCCURRED_AT = new Date('2026-09-25T12:00:00.000Z');

describe('DiscordClientService deferred commands', () => {
  let listener: Mock<InteractionHandledListener>;
  let discord: DiscordJsMocks;
  let commandDeferral: MockProxy<CommandDeferralService>;

  const flush = () => new Promise((resolve) => setImmediate(resolve));

  /**
   * Compiles the subject with a configured admin role id, which the service
   * reads at construction. Called only from the `beforeEach` of the nested
   * describes below.
   */
  async function compile(
    adminRoleId: string | undefined,
  ): Promise<DiscordClientService> {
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
        { provide: DEBUG_COMMAND_ROLE_ID, useValue: undefined },
        { provide: ADMIN_COMMAND_ROLE_ID, useValue: adminRoleId },
        HandledInteractionBuilderService,
        InteractionReplyShapeService,
        ShareButtonService,
        ChannelPostPermissionService,
        { provide: AutoDeferralService, useValue: inTimeAutoDeferral() },
        { provide: CommandDeferralService, useValue: commandDeferral },
        {
          provide: ReplyProgressService,
          useValue: mock<ReplyProgressService>(),
        },
        { provide: ShareReplyService, useValue: mock<ShareReplyService>() },
        { provide: ErrorLogService, useValue: mock<ErrorLogService>() },
      ],
    }).compile();
    const service = moduleRef.get(DiscordClientService);
    service.onModuleInit();
    service.registerInteractionHandledListener(listener);
    return service;
  }

  function interactionHandler(): (interaction: unknown) => void {
    const call = discord.client.on.mock.calls.find(
      ([event]) => event === 'interactionCreate',
    );
    if (!call) throw new Error('interactionCreate handler not registered');
    return call[1] as (interaction: unknown) => void;
  }

  /**
   * Deferring is `CommandDeferralService`'s job and is mocked here, so a test
   * of the reply after a deferral passes `deferred: true`: the interaction's
   * state once the deferral took effect, which is what `sendReply` checks.
   */
  function commandInteraction(
    overrides: Record<string, unknown> = {},
  ): Record<string, unknown> {
    const interaction: Record<string, unknown> = {
      isAutocomplete: () => false,
      isButton: () => false,
      isStringSelectMenu: () => false,
      isChatInputCommand: () => true,
      commandName: 'slowstuff',
      createdAt: OCCURRED_AT,
      user: { tag: 'spacejens#0001', id: 'u1', username: 'spacejens' },
      guildId: 'g1',
      guild: { name: 'The Pitch' },
      member: { roles: [] },
      channelId: 'c1',
      channel: { name: 'general' },
      options: { data: [] },
      deferred: false,
      replied: false,
      reply: vi.fn().mockResolvedValue(undefined),
      editReply: vi.fn().mockResolvedValue(undefined),
      ...overrides,
    };
    return interaction;
  }

  beforeEach(() => {
    discord = installDiscordJsMocks();
    discord.client.destroy.mockResolvedValue(undefined);
    discord.client.application.commands.set.mockResolvedValue(undefined);
    listener = vi.fn<InteractionHandledListener>().mockResolvedValue(undefined);
    commandDeferral = mock<CommandDeferralService>();
  });

  afterEach(() => {
    resetDiscordJsMocks();
  });

  describe('with no admin role configured', () => {
    let service: DiscordClientService;

    beforeEach(async () => {
      service = await compile(undefined);
    });

    it('defers through the command deferral before running the command, then edits the deferred reply with its result', async () => {
      const execute = vi.fn().mockResolvedValue('the answer');
      const definition = {
        name: 'slowstuff',
        description: 'Slow',
        deferEphemeral: true,
        deferredMessage: 'Working on it.',
        execute,
      };
      await service.registerCommands([definition]);
      const interaction = commandInteraction({ deferred: true });

      interactionHandler()(interaction);
      await flush();

      expect(commandDeferral.defer).toHaveBeenCalledWith(
        interaction,
        definition,
      );
      expect(commandDeferral.defer.mock.invocationCallOrder[0]).toBeLessThan(
        defined(execute.mock.invocationCallOrder[0]),
      );
      expect(interaction.editReply).toHaveBeenCalledWith({
        content: 'the answer',
        components: [EXPECTED_SHARE_ROW],
      });
      expect(interaction.reply).not.toHaveBeenCalled();
    });

    it('drops the reply-only flags when editing a deferred reply with an embed', async () => {
      const embeds = [{ title: 'Done' }];
      await service.registerCommands([
        {
          name: 'slowstuff',
          description: 'Slow',
          deferEphemeral: true,
          execute: vi.fn().mockResolvedValue({ embeds, flags: 64 }),
        },
      ]);
      const interaction = commandInteraction({ deferred: true });

      interactionHandler()(interaction);
      await flush();

      expect(interaction.editReply).toHaveBeenCalledWith({
        content: null,
        embeds,
        components: [EXPECTED_SHARE_ROW],
      });
    });

    it('edits the deferred reply with the generic failure text when the command throws, and records the failure', async () => {
      await service.registerCommands([
        {
          name: 'slowstuff',
          description: 'Slow',
          deferEphemeral: true,
          execute: vi.fn().mockRejectedValue(new Error('boom')),
        },
      ]);
      const interaction = commandInteraction({ deferred: true });

      interactionHandler()(interaction);
      await flush();

      expect(interaction.editReply).toHaveBeenCalledWith({
        content: 'I am badly hurt',
        components: [EXPECTED_SHARE_ROW],
      });
      expect(interaction.reply).not.toHaveBeenCalled();
      expect(listener).toHaveBeenCalledWith(
        expect.objectContaining({ outcome: 'failure' }),
      );
    });

    it('replies directly when the interaction was not deferred', async () => {
      await service.registerCommands([
        {
          name: 'slowstuff',
          description: 'Fast',
          execute: vi.fn().mockResolvedValue('the answer'),
        },
      ]);
      const interaction = commandInteraction();

      interactionHandler()(interaction);
      await flush();

      expect(interaction.editReply).not.toHaveBeenCalled();
      expect(interaction.reply).toHaveBeenCalledWith({
        content: 'the answer',
        flags: 64,
        components: [EXPECTED_SHARE_ROW],
      });
    });

    it('falls back to a plain failure reply and still notifies listeners when deferring throws', async () => {
      const execute = vi.fn();
      await service.registerCommands([
        {
          name: 'slowstuff',
          description: 'Slow',
          deferEphemeral: true,
          execute,
        },
      ]);
      commandDeferral.defer.mockRejectedValue(new Error('expired interaction'));
      const interaction = commandInteraction();

      interactionHandler()(interaction);
      await flush();

      expect(execute).not.toHaveBeenCalled();
      expect(interaction.editReply).not.toHaveBeenCalled();
      expect(interaction.reply).toHaveBeenCalledWith({
        content: 'I am badly hurt',
        flags: 64,
        components: [EXPECTED_SHARE_ROW],
      });
      expect(listener).toHaveBeenCalledWith(
        expect.objectContaining({ outcome: 'failure' }),
      );
    });

    it('still notifies listeners when both deferring and the fallback failure reply throw', async () => {
      const execute = vi.fn();
      await service.registerCommands([
        {
          name: 'slowstuff',
          description: 'Slow',
          deferEphemeral: true,
          execute,
        },
      ]);
      commandDeferral.defer.mockRejectedValue(new Error('expired interaction'));
      const interaction = commandInteraction({
        reply: vi.fn().mockRejectedValue(new Error('also expired')),
      });

      await expect(
        (async () => {
          interactionHandler()(interaction);
          await flush();
        })(),
      ).resolves.not.toThrow();

      expect(listener).toHaveBeenCalledWith(
        expect.objectContaining({ outcome: 'failure' }),
      );
    });

    it('edits an already-deferred button reply instead of sending a plain reply', async () => {
      const handler = vi.fn().mockResolvedValue('era details');
      service.registerButtonHandler('deepdive:era:', handler);
      const reply = vi.fn().mockResolvedValue(undefined);
      const editReply = vi.fn().mockResolvedValue(undefined);
      const interaction = {
        isAutocomplete: () => false,
        isButton: () => true,
        isStringSelectMenu: () => false,
        isChatInputCommand: () => false,
        customId: 'deepdive:era:7',
        user: { tag: 'testuser#0001', id: '123' },
        channelId: '456',
        channel: { name: 'test-channel' },
        deferred: true,
        replied: false,
        reply,
        editReply,
      };
      interactionHandler()(interaction);
      await flush();
      expect(editReply).toHaveBeenCalledWith('era details');
      expect(reply).not.toHaveBeenCalled();
    });

    it('edits an already-deferred button reply with the failure message when the handler throws', async () => {
      service.registerButtonHandler(
        'deepdive:era:',
        vi.fn().mockRejectedValue(new Error('boom')),
      );
      const reply = vi.fn().mockResolvedValue(undefined);
      const editReply = vi.fn().mockResolvedValue(undefined);
      interactionHandler()({
        isAutocomplete: () => false,
        isButton: () => true,
        isStringSelectMenu: () => false,
        isChatInputCommand: () => false,
        customId: 'deepdive:era:7',
        user: { tag: 'u#1', id: '1' },
        channelId: '2',
        channel: { name: 'c' },
        deferred: true,
        replied: false,
        reply,
        editReply,
      });
      await flush();
      expect(editReply).toHaveBeenCalledWith('I am badly hurt');
      expect(reply).not.toHaveBeenCalled();
    });
  });

  describe('with an admin role configured', () => {
    let service: DiscordClientService;

    beforeEach(async () => {
      service = await compile('admin-role-1');
    });

    it('refuses a denied deferred command with a plain reply, never deferring', async () => {
      const execute = vi.fn();
      await service.registerCommands([
        {
          name: 'slowstuff',
          description: 'Slow',
          deferEphemeral: true,
          restrictedRole: 'admin',
          execute,
        },
      ]);
      const interaction = commandInteraction();

      interactionHandler()(interaction);
      await flush();

      expect(commandDeferral.defer).not.toHaveBeenCalled();
      expect(execute).not.toHaveBeenCalled();
      expect(interaction.reply).toHaveBeenCalledWith({
        content: "You don't have permission to use this command.",
        flags: 64,
        components: [EXPECTED_SHARE_ROW],
      });
    });
  });
});
