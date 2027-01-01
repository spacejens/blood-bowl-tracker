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
import { ReplyTimeLimitError } from './reply-time-limit-error';
import {
  SHARE_BUTTON_CUSTOM_ID,
  ShareButtonService,
} from './share-button.service';
import { ShareReplyService } from './share-reply.service';

const TIME_LIMIT_MESSAGE = 'That took too long, please try again.';

describe('DiscordClientService auto-deferral', () => {
  let service: DiscordClientService;
  let listener: Mock<InteractionHandledListener>;
  let discord: DiscordJsMocks;
  let autoDeferral: MockProxy<AutoDeferralService>;
  let shareReply: MockProxy<ShareReplyService>;

  const flush = () => new Promise((resolve) => setImmediate(resolve));

  async function dispatch(interaction: unknown): Promise<void> {
    const call = discord.client.on.mock.calls.find(
      ([event]) => event === 'interactionCreate',
    );
    if (!call) throw new Error('interactionCreate handler not registered');
    (call[1] as (interaction: unknown) => void)(interaction);
    await flush();
  }

  /** In a direct message, so that no reply carries the share button. */
  function interactionOf(
    kind: 'button' | 'selectMenu' | 'command',
    overrides: Record<string, unknown> = {},
  ): Record<string, unknown> {
    return {
      isAutocomplete: () => false,
      isButton: () => kind === 'button',
      isStringSelectMenu: () => kind === 'selectMenu',
      isChatInputCommand: () => kind === 'command',
      commandName: 'facts',
      customId: 'facts:42',
      values: ['7'],
      options: { data: [] },
      user: { tag: 'spacejens#0001', id: 'u1', username: 'spacejens' },
      guildId: null,
      channelId: 'c1',
      channel: { name: 'general' },
      deferred: false,
      replied: false,
      reply: vi.fn().mockResolvedValue(undefined),
      editReply: vi.fn().mockResolvedValue(undefined),
      ...overrides,
    };
  }

  beforeEach(async () => {
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    discord = installDiscordJsMocks();
    autoDeferral = inTimeAutoDeferral();
    shareReply = mock<ShareReplyService>();
    listener = vi.fn<InteractionHandledListener>().mockResolvedValue(undefined);
    const moduleRef = await Test.createTestingModule({
      providers: [
        DiscordClientService,
        MemberRoleAccessService,
        HandledInteractionBuilderService,
        InteractionReplyShapeService,
        ShareButtonService,
        ChannelPostPermissionService,
        { provide: AutoDeferralService, useValue: autoDeferral },
        {
          provide: CommandDeferralService,
          useValue: mock<CommandDeferralService>(),
        },
        {
          provide: ReplyProgressService,
          useValue: mock<ReplyProgressService>(),
        },
        { provide: ShareReplyService, useValue: shareReply },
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

  describe.each(['button', 'selectMenu', 'command'] as const)(
    'for a %s',
    (kind) => {
      beforeEach(async () => {
        const handler = () => Promise.resolve('facts');
        service.registerButtonHandler('facts:', handler);
        service.registerSelectMenuHandler('facts:', handler);
        await service.registerCommands([
          { name: 'facts', description: 'Facts', execute: handler },
        ]);
      });

      it('runs the handler under the auto-deferral', async () => {
        const interaction = interactionOf(kind);

        await dispatch(interaction);

        expect(autoDeferral.run).toHaveBeenCalledExactlyOnceWith(
          interaction,
          expect.any(Function),
        );
        expect(interaction.reply).toHaveBeenCalledWith({
          content: 'facts',
          flags: 64,
        });
      });

      it('edits the result into a reply deferred meanwhile', async () => {
        const interaction = interactionOf(kind);
        autoDeferral.run.mockImplementation((running) => {
          running.deferred = true;
          return Promise.resolve('slow facts');
        });

        await dispatch(interaction);

        expect(interaction.editReply).toHaveBeenCalledWith('slow facts');
        expect(interaction.reply).not.toHaveBeenCalled();
        expect(listener).toHaveBeenCalledWith(
          expect.objectContaining({ outcome: 'success' }),
        );
      });

      it('tells the user when the time limit passed, and records a failure', async () => {
        autoDeferral.run.mockRejectedValue(new ReplyTimeLimitError());
        const interaction = interactionOf(kind, { deferred: true });

        await dispatch(interaction);

        expect(interaction.editReply).toHaveBeenCalledExactlyOnceWith(
          TIME_LIMIT_MESSAGE,
        );
        expect(listener).toHaveBeenCalledExactlyOnceWith(
          expect.objectContaining({
            outcome: 'failure',
            errorMessage:
              'The handler did not finish within the reply time limit',
          }),
        );
      });
    },
  );

  it('shares nothing and records no detail when a private handler times out', async () => {
    service.registerButtonHandler('vote:', () => Promise.resolve('voted'), {
      isPrivate: true,
    });
    autoDeferral.run.mockRejectedValue(new ReplyTimeLimitError());
    // In a guild, where a reply that is not private gets the share button.
    const interaction = interactionOf('button', {
      customId: 'vote:42',
      guildId: 'g1',
      deferred: true,
    });

    await dispatch(interaction);

    expect(interaction.editReply).toHaveBeenCalledExactlyOnceWith(
      TIME_LIMIT_MESSAGE,
    );
    expect(listener).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        outcome: 'failure',
        errorMessage: 'A private interaction failed; see the log',
      }),
    );
  });

  it('leaves a command that defers up front alone', async () => {
    await service.registerCommands([
      {
        name: 'facts',
        description: 'Facts',
        deferEphemeral: true,
        execute: () => Promise.resolve('facts'),
      },
    ]);
    const interaction = interactionOf('command', { deferred: true });

    await dispatch(interaction);

    expect(autoDeferral.run).not.toHaveBeenCalled();
    expect(interaction.editReply).toHaveBeenCalledWith('facts');
  });

  it.each(['button', 'selectMenu'] as const)(
    'leaves a %s handler that acknowledges itself alone',
    async (kind) => {
      const handler = () => Promise.resolve('facts');
      const options = { acknowledgesItself: true };
      service.registerButtonHandler('facts:', handler, options);
      service.registerSelectMenuHandler('facts:', handler, options);
      const interaction = interactionOf(kind);

      await dispatch(interaction);

      expect(autoDeferral.run).not.toHaveBeenCalled();
      expect(interaction.reply).toHaveBeenCalledWith({
        content: 'facts',
        flags: 64,
      });
    },
  );

  it('leaves the share button alone', async () => {
    shareReply.share.mockResolvedValue('explanation');

    await dispatch(
      interactionOf('button', { customId: SHARE_BUTTON_CUSTOM_ID }),
    );

    expect(shareReply.share).toHaveBeenCalledOnce();
    expect(autoDeferral.run).not.toHaveBeenCalled();
  });
});
