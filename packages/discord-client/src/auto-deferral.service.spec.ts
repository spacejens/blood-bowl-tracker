import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { RepliableInteraction } from 'discord.js';
import { DiscordAPIError, MessageFlags, RESTJSONErrorCodes } from 'discord.js';
import type { Mock, MockInstance } from 'vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import {
  AUTO_DEFER_AFTER_MS,
  AutoDeferralService,
  REPLY_TIME_LIMIT_MS,
} from './auto-deferral.service';
import { ReplyTimeLimitError } from './reply-time-limit-error';

describe('AutoDeferralService', () => {
  let service: AutoDeferralService;
  let errorLog: MockProxy<ErrorLogService>;
  let warn: MockInstance<Logger['warn']>;
  let deferReply: Mock<() => Promise<undefined>>;
  let interaction: RepliableInteraction;

  /** Starts a run and records how it settles, without awaiting it. */
  function start(work: () => Promise<string>): {
    running: Promise<string>;
    settled: Mock<(outcome: unknown) => void>;
  } {
    const settled = vi.fn<(outcome: unknown) => void>();
    const running = service.run(interaction, work);
    running.then(settled, settled);
    return { running, settled };
  }

  beforeEach(async () => {
    vi.useFakeTimers();
    warn = vi
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);
    errorLog = mock<ErrorLogService>();
    deferReply = vi.fn<() => Promise<undefined>>().mockResolvedValue(undefined);
    interaction = { id: 'i1', deferReply } as unknown as RepliableInteraction;
    const moduleRef = await Test.createTestingModule({
      providers: [
        AutoDeferralService,
        { provide: ErrorLogService, useValue: errorLog },
      ],
    }).compile();
    service = moduleRef.get(AutoDeferralService);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('never defers for a handler that finishes in time', async () => {
    const work = Promise.withResolvers<string>();
    const { running } = start(() => work.promise);

    await vi.advanceTimersByTimeAsync(AUTO_DEFER_AFTER_MS - 1);
    work.resolve('facts');

    await expect(running).resolves.toBe('facts');
    expect(vi.getTimerCount()).toBe(0);
    expect(deferReply).not.toHaveBeenCalled();
  });

  it('defers privately for a slow handler, and still returns its result', async () => {
    const work = Promise.withResolvers<string>();
    const { running } = start(() => work.promise);

    await vi.advanceTimersByTimeAsync(AUTO_DEFER_AFTER_MS);

    expect(deferReply).toHaveBeenCalledExactlyOnceWith({
      flags: MessageFlags.Ephemeral,
    });
    work.resolve('facts');
    await expect(running).resolves.toBe('facts');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('waits for a deferral in flight before returning the result', async () => {
    const deferral = Promise.withResolvers<undefined>();
    deferReply.mockReturnValue(deferral.promise);
    const work = Promise.withResolvers<string>();
    const { settled } = start(() => work.promise);
    await vi.advanceTimersByTimeAsync(AUTO_DEFER_AFTER_MS);

    work.resolve('facts');
    await vi.advanceTimersByTimeAsync(0);
    expect(settled).not.toHaveBeenCalled();

    deferral.resolve(undefined);
    await vi.advanceTimersByTimeAsync(0);
    expect(settled).toHaveBeenCalledExactlyOnceWith('facts');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('waits for a deferral in flight before passing on a failure', async () => {
    const deferral = Promise.withResolvers<undefined>();
    deferReply.mockReturnValue(deferral.promise);
    const work = Promise.withResolvers<string>();
    const { settled } = start(() => work.promise);
    await vi.advanceTimersByTimeAsync(AUTO_DEFER_AFTER_MS);

    const error = new Error('boom');
    work.reject(error);
    await vi.advanceTimersByTimeAsync(0);
    expect(settled).not.toHaveBeenCalled();

    deferral.resolve(undefined);
    await vi.advanceTimersByTimeAsync(0);
    expect(settled).toHaveBeenCalledExactlyOnceWith(error);
  });

  it('leaves no timer behind when the handler throws at once', async () => {
    const error = new Error('boom');

    await expect(
      service.run(interaction, () => {
        throw error;
      }),
    ).rejects.toBe(error);

    expect(vi.getTimerCount()).toBe(0);
  });

  it('logs a failed deferral and waits for the handler without a limit', async () => {
    const error = new Error('Discord said no');
    deferReply.mockRejectedValue(error);
    const work = Promise.withResolvers<string>();
    const { running, settled } = start(() => work.promise);

    await vi.advanceTimersByTimeAsync(REPLY_TIME_LIMIT_MS * 2);
    expect(settled).not.toHaveBeenCalled();
    expect(errorLog.logWarn).toHaveBeenCalledWith(
      expect.anything(),
      'Failed to defer the slow reply to interaction i1',
      error,
    );

    work.resolve('facts');
    await expect(running).resolves.toBe('facts');
  });

  it('takes a deferral Discord had already accepted as done', async () => {
    const code = RESTJSONErrorCodes.InteractionHasAlreadyBeenAcknowledged;
    const error = new DiscordAPIError(
      { code, message: 'Interaction has already been acknowledged.' },
      code,
      400,
      'POST',
      '/interactions/i1/token/callback',
      {},
    );
    deferReply.mockRejectedValue(error);
    const { settled } = start(() => Promise.withResolvers<string>().promise);

    await vi.advanceTimersByTimeAsync(AUTO_DEFER_AFTER_MS);

    expect(interaction.deferred).toBe(true);
    expect(errorLog.logWarn).toHaveBeenCalledWith(
      expect.anything(),
      'Failed to defer the slow reply to interaction i1',
      error,
    );
    await vi.advanceTimersByTimeAsync(
      REPLY_TIME_LIMIT_MS - AUTO_DEFER_AFTER_MS,
    );
    expect(settled).toHaveBeenCalledExactlyOnceWith(
      expect.any(ReplyTimeLimitError),
    );
  });

  describe('time limit', () => {
    it('gives up on a deferred handler once the limit passes', async () => {
      const { settled } = start(() => Promise.withResolvers<string>().promise);

      await vi.advanceTimersByTimeAsync(REPLY_TIME_LIMIT_MS - 1);
      expect(settled).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(1);
      expect(settled).toHaveBeenCalledExactlyOnceWith(
        expect.any(ReplyTimeLimitError),
      );
    });

    it('counts a slow deferral towards the limit', async () => {
      const deferral = Promise.withResolvers<undefined>();
      deferReply.mockReturnValue(deferral.promise);
      const { settled } = start(() => Promise.withResolvers<string>().promise);
      await vi.advanceTimersByTimeAsync(AUTO_DEFER_AFTER_MS + 1_000);
      deferral.resolve(undefined);

      await vi.advanceTimersByTimeAsync(
        REPLY_TIME_LIMIT_MS - AUTO_DEFER_AFTER_MS - 1_000 - 1,
      );
      expect(settled).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(1);
      expect(settled).toHaveBeenCalledExactlyOnceWith(
        expect.any(ReplyTimeLimitError),
      );
    });

    it('logs and discards a result that comes after the limit', async () => {
      const work = Promise.withResolvers<string>();
      const { settled } = start(() => work.promise);
      await vi.advanceTimersByTimeAsync(REPLY_TIME_LIMIT_MS);

      work.resolve('facts');
      await vi.advanceTimersByTimeAsync(0);

      expect(settled).toHaveBeenCalledOnce();
      expect(warn).toHaveBeenCalledWith(
        'Discarded the late reply to interaction i1',
      );
    });

    it('logs and discards a failure that comes after the limit', async () => {
      const work = Promise.withResolvers<string>();
      const { settled } = start(() => work.promise);
      await vi.advanceTimersByTimeAsync(REPLY_TIME_LIMIT_MS);

      const error = new Error('boom');
      work.reject(error);
      await vi.advanceTimersByTimeAsync(0);

      expect(settled).toHaveBeenCalledOnce();
      expect(errorLog.logWarn).toHaveBeenCalledWith(
        expect.anything(),
        'Discarded the late failure of interaction i1',
        error,
      );
    });
  });

  describe('claim', () => {
    it('does nothing for an interaction that is not watched', async () => {
      await expect(service.claim(interaction)).resolves.toBeUndefined();
    });

    it('stops the auto-deferral and the limit', async () => {
      const work = Promise.withResolvers<string>();
      const { running, settled } = start(() => work.promise);

      await service.claim(interaction);
      await vi.advanceTimersByTimeAsync(REPLY_TIME_LIMIT_MS * 2);

      expect(deferReply).not.toHaveBeenCalled();
      expect(settled).not.toHaveBeenCalled();
      work.resolve('facts');
      await expect(running).resolves.toBe('facts');
    });

    it('stops the limit of an interaction already deferred', async () => {
      const { settled } = start(() => Promise.withResolvers<string>().promise);
      await vi.advanceTimersByTimeAsync(AUTO_DEFER_AFTER_MS);

      await service.claim(interaction);
      await vi.advanceTimersByTimeAsync(REPLY_TIME_LIMIT_MS * 2);

      expect(settled).not.toHaveBeenCalled();
    });

    it('waits for a deferral in flight, and starts no limit after it', async () => {
      const deferral = Promise.withResolvers<undefined>();
      deferReply.mockReturnValue(deferral.promise);
      const { settled } = start(() => Promise.withResolvers<string>().promise);
      await vi.advanceTimersByTimeAsync(AUTO_DEFER_AFTER_MS);
      const claimed = vi.fn();

      void service.claim(interaction).then(claimed);
      await vi.advanceTimersByTimeAsync(0);
      expect(claimed).not.toHaveBeenCalled();

      deferral.resolve(undefined);
      await vi.advanceTimersByTimeAsync(REPLY_TIME_LIMIT_MS * 2);
      expect(claimed).toHaveBeenCalledOnce();
      expect(settled).not.toHaveBeenCalled();
    });

    it('refuses once the limit has passed', async () => {
      start(() => Promise.withResolvers<string>().promise);
      await vi.advanceTimersByTimeAsync(REPLY_TIME_LIMIT_MS);

      await expect(service.claim(interaction)).rejects.toBeInstanceOf(
        ReplyTimeLimitError,
      );
    });
  });
});
