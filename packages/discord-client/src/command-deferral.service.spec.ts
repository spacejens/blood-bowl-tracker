import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import type { RepliableInteraction } from 'discord.js';
import { MessageFlags } from 'discord.js';
import type { Mock } from 'vitest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { AutoDeferralService } from './auto-deferral.service';
import { CommandDeferralService } from './command-deferral.service';
import { ReplyTimeLimitError } from './reply-time-limit-error';

describe('CommandDeferralService', () => {
  let service: CommandDeferralService;
  let autoDeferral: MockProxy<AutoDeferralService>;
  let errorLog: MockProxy<ErrorLogService>;
  let interaction: MockProxy<RepliableInteraction>;
  let deferReply: Mock;

  beforeEach(async () => {
    autoDeferral = mock<AutoDeferralService>();
    errorLog = mock<ErrorLogService>();
    deferReply = vi.fn();
    interaction = Object.assign(mock<RepliableInteraction>(), {
      deferReply,
      deferred: false,
    });
    const moduleRef = await Test.createTestingModule({
      providers: [
        CommandDeferralService,
        { provide: AutoDeferralService, useValue: autoDeferral },
        { provide: ErrorLogService, useValue: errorLog },
      ],
    }).compile();
    service = moduleRef.get(CommandDeferralService);
  });

  it('neither defers nor replies for a command that does not opt in', async () => {
    await service.defer(interaction, {
      name: 'fast',
      deferredMessage: 'Working on it.',
    });

    expect(autoDeferral.claim).not.toHaveBeenCalled();
    expect(deferReply).not.toHaveBeenCalled();
    expect(interaction.editReply).not.toHaveBeenCalled();
  });

  it('leaves a stand-in interaction that cannot be deferred alone', async () => {
    const standIn = mock<RepliableInteraction>();

    await service.defer(standIn, {
      name: 'slow',
      deferEphemeral: true,
      deferredMessage: 'Working on it.',
    });

    expect(autoDeferral.claim).not.toHaveBeenCalled();
    expect(standIn.editReply).not.toHaveBeenCalled();
  });

  it('defers ephemerally and sends nothing more for a command with no deferred message', async () => {
    await service.defer(interaction, { name: 'slow', deferEphemeral: true });

    expect(deferReply).toHaveBeenCalledWith({
      flags: MessageFlags.Ephemeral,
    });
    expect(interaction.editReply).not.toHaveBeenCalled();
  });

  it('edits the deferred reply with the deferred message once deferred', async () => {
    await service.defer(interaction, {
      name: 'slow',
      deferEphemeral: true,
      deferredMessage: 'Working on it.',
    });

    expect(interaction.editReply).toHaveBeenCalledWith('Working on it.');
    expect(defined(deferReply.mock.invocationCallOrder[0])).toBeLessThan(
      defined(interaction.editReply.mock.invocationCallOrder[0]),
    );
    expect(errorLog.logWarn).not.toHaveBeenCalled();
  });

  it('claims the interaction from the auto-deferral before deferring it', async () => {
    await service.defer(interaction, { name: 'slow', deferEphemeral: true });

    expect(autoDeferral.claim).toHaveBeenCalledWith(interaction);
    expect(autoDeferral.claim).toHaveBeenCalledBefore(deferReply);
  });

  it('only shows the deferred message when the auto-deferral got there first', async () => {
    autoDeferral.claim.mockImplementation((claimed) => {
      claimed.deferred = true;
      return Promise.resolve();
    });

    await service.defer(interaction, {
      name: 'slow',
      deferEphemeral: true,
      deferredMessage: 'Working on it.',
    });

    expect(deferReply).not.toHaveBeenCalled();
    expect(interaction.editReply).toHaveBeenCalledWith('Working on it.');
  });

  it('rejects without touching the reply when the time limit has passed', async () => {
    const error = new ReplyTimeLimitError();
    autoDeferral.claim.mockRejectedValue(error);

    await expect(
      service.defer(interaction, {
        name: 'slow',
        deferEphemeral: true,
        deferredMessage: 'Working on it.',
      }),
    ).rejects.toBe(error);

    expect(deferReply).not.toHaveBeenCalled();
    expect(interaction.editReply).not.toHaveBeenCalled();
  });

  it('logs a warning instead of failing when the deferred message cannot be sent', async () => {
    const error = new Error('Discord said no');
    interaction.editReply.mockRejectedValue(error);

    await expect(
      service.defer(interaction, {
        name: 'slow',
        deferEphemeral: true,
        deferredMessage: 'Working on it.',
      }),
    ).resolves.toBeUndefined();

    expect(errorLog.logWarn).toHaveBeenCalledWith(
      expect.anything(),
      'Failed to send the /slow deferred message',
      error,
    );
  });

  it('lets a failing deferral reject, without sending the deferred message', async () => {
    const error = new Error('expired interaction');
    deferReply.mockRejectedValue(error);

    await expect(
      service.defer(interaction, {
        name: 'slow',
        deferEphemeral: true,
        deferredMessage: 'Working on it.',
      }),
    ).rejects.toBe(error);

    expect(interaction.editReply).not.toHaveBeenCalled();
  });
});
