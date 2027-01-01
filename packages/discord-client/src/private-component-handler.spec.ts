import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { Mock, MockInstance } from 'vitest';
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
import { ShareButtonService } from './share-button.service';
import { ShareReplyService } from './share-reply.service';

const OCCURRED_AT = new Date('2026-09-09T12:00:00.000Z');

/**
 * A private handler's side of the dispatcher: its replies cannot be shared,
 * and neither listeners nor the log are told what the user chose.
 */
describe('DiscordClientService private component handlers', () => {
  let service: DiscordClientService;
  let listener: Mock<InteractionHandledListener>;
  let discord: DiscordJsMocks;
  let errorLog: MockProxy<ErrorLogService>;
  let shareReply: MockProxy<ShareReplyService>;
  let log: MockInstance<Logger['log']>;

  const flush = () => new Promise((resolve) => setImmediate(resolve));

  function interactionHandler(): (interaction: unknown) => void {
    const call = discord.client.on.mock.calls.find(
      ([event]) => event === 'interactionCreate',
    );
    if (!call) throw new Error('interactionCreate handler not registered');
    return call[1] as (interaction: unknown) => void;
  }

  function buttonInteraction(
    overrides: Record<string, unknown> = {},
  ): Record<string, unknown> {
    return {
      isAutocomplete: () => false,
      isButton: () => true,
      isStringSelectMenu: () => false,
      isChatInputCommand: () => false,
      customId: 'deepdive:era:42',
      createdAt: OCCURRED_AT,
      user: { tag: 'spacejens#0001', id: 'u1', username: 'spacejens' },
      guildId: 'g1',
      guild: { name: 'The Pitch' },
      member: { nickname: 'Skitter' },
      channelId: 'c1',
      channel: { name: 'general' },
      reply: vi.fn().mockResolvedValue(undefined),
      ...overrides,
    };
  }

  function selectMenuInteraction(
    overrides: Record<string, unknown> = {},
  ): Record<string, unknown> {
    return {
      ...buttonInteraction(),
      isButton: () => false,
      isStringSelectMenu: () => true,
      customId: 'deepdive:era:menu:0',
      values: ['7', '9'],
      ...overrides,
    };
  }

  beforeEach(async () => {
    errorLog = mock<ErrorLogService>();
    discord = installDiscordJsMocks();
    discord.client.destroy.mockResolvedValue(undefined);
    shareReply = mock<ShareReplyService>();
    log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    listener = vi.fn<InteractionHandledListener>().mockResolvedValue(undefined);
    const moduleRef = await Test.createTestingModule({
      providers: [
        DiscordClientService,
        MemberRoleAccessService,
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
        { provide: ShareReplyService, useValue: shareReply },
        { provide: DISCORD_BOT_TOKEN, useValue: 'my-token' },
        { provide: DISCORD_GATEWAY_CLIENT, useValue: discord.client },
        {
          provide: DiscordRestFactoryService,
          useValue: mock<DiscordRestFactoryService>(),
        },
        { provide: ErrorLogService, useValue: errorLog },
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

  it('answers without a share button or a share prompt', async () => {
    service.registerButtonHandler('vote:', () => Promise.resolve('secret'), {
      isPrivate: true,
    });
    const interaction = buttonInteraction({ customId: 'vote:32' });

    interactionHandler()(interaction);
    await flush();

    expect(interaction.reply).toHaveBeenCalledWith({
      content: 'secret',
      flags: 64,
    });
    expect(shareReply.offerPrompt).not.toHaveBeenCalled();
  });

  it('edits a deferred reply without a share button', async () => {
    service.registerButtonHandler('vote:', () => Promise.resolve('secret'), {
      isPrivate: true,
    });
    const editReply = vi.fn().mockResolvedValue(undefined);

    interactionHandler()(
      buttonInteraction({ customId: 'vote:32', deferred: true, editReply }),
    );
    await flush();

    expect(editReply).toHaveBeenCalledWith('secret');
  });

  it('records and logs a click without the rest of its customId', async () => {
    service.registerButtonHandler('vote:', () => Promise.resolve('ok'), {
      isPrivate: true,
    });

    interactionHandler()(buttonInteraction({ customId: 'vote:777' }));
    await flush();

    expect(listener.mock.calls[0]?.[0]).toMatchObject({
      kind: 'button',
      name: 'vote:',
      parameters: [],
    });
    expect(JSON.stringify(log.mock.calls)).not.toContain('777');
  });

  it('records and logs a selection without what was selected', async () => {
    service.registerSelectMenuHandler('vote:', () => Promise.resolve('ok'), {
      isPrivate: true,
    });

    interactionHandler()(
      selectMenuInteraction({ customId: 'vote:32:1', values: ['777'] }),
    );
    await flush();

    expect(listener.mock.calls[0]?.[0]).toMatchObject({
      kind: 'select_menu',
      name: 'vote:',
      outcome: 'success',
      parameters: [],
    });
    expect(JSON.stringify(log.mock.calls)).not.toContain('777');
    expect(log).toHaveBeenCalledWith(
      expect.stringContaining('Handled select menu vote: from'),
    );
  });

  it('records a failure without its message, which may hold the choice', async () => {
    service.registerSelectMenuHandler(
      'vote:',
      () => Promise.reject(new Error('insert failed, params: 777')),
      { isPrivate: true },
    );
    const interaction = selectMenuInteraction({
      customId: 'vote:32:1',
      values: ['777'],
    });

    interactionHandler()(interaction);
    await flush();

    expect(listener.mock.calls[0]?.[0]).toMatchObject({
      outcome: 'failure',
      errorMessage: 'A private interaction failed; see the log',
      parameters: [],
    });
    expect(JSON.stringify(listener.mock.calls)).not.toContain('777');
    expect(interaction.reply).toHaveBeenCalledWith({
      content: 'I am badly hurt',
      flags: 64,
    });
  });

  it('tells which components are private', () => {
    service.registerButtonHandler('vote:', vi.fn(), { isPrivate: true });
    service.registerSelectMenuHandler('pick:', vi.fn(), { isPrivate: true });
    service.registerButtonHandler('open:', vi.fn());

    expect(service.isPrivateComponent('vote:32')).toBe(true);
    expect(service.isPrivateComponent('pick:32')).toBe(true);
    expect(service.isPrivateComponent('open:32')).toBe(false);
    expect(service.isPrivateComponent('other')).toBe(false);
  });
});
