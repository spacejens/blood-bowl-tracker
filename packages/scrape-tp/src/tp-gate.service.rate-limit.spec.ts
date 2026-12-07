import { Logger } from '@nestjs/common';
import type { Mock } from 'vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';

import { TpBlockedError } from './tp-blocked.error';
import type { TpGateService } from './tp-gate.service';
import { compileGate } from './tp-gate.test-helpers';
import { TpRateLimitedError } from './tp-rate-limited.error';
import type { TpRetryAfterService } from './tp-retry-after.service';

const MINUTE = 60_000;
const T0 = Date.parse('2026-09-29T12:00:00.000Z');
const PAGE = 'https://tp.example/blood-bowl/a/news';

describe('TpGateService rate limiting (HTTP 429)', () => {
  let gate: TpGateService;
  let retryAfter: MockProxy<TpRetryAfterService>;
  let request: Mock<() => Promise<string>>;

  /**
   * The implementation of a request TP answers with 429: it throws the
   * gate's signal. The rejected promise is built only when called.
   */
  const rateLimited =
    (header: string | null = null) =>
    (): Promise<string> =>
      Promise.reject(gate.rateLimited(header));

  /** A request TP answers with 429 `times` times, then with 2xx. */
  function limitedThenOk(times: number): Mock<() => Promise<string>> {
    const fn = vi.fn<() => Promise<string>>();
    for (let i = 0; i < times; i++) {
      fn.mockImplementationOnce(rateLimited());
    }
    return fn.mockImplementation(() => {
      gate.succeeded();
      return Promise.resolve('ok');
    });
  }

  beforeEach(async () => {
    ({ gate, retryAfter } = await compileGate());
    request = vi.fn<() => Promise<string>>().mockResolvedValue('ok');
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    vi.setSystemTime(T0);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('pauses as long as Retry-After says, then repeats the request in its turn and returns its result', async () => {
    retryAfter.pauseMs.mockReturnValue(2 * MINUTE);
    const fn = vi
      .fn<() => Promise<string>>()
      .mockImplementationOnce(rateLimited('120'))
      .mockResolvedValue('ok');

    const turn = gate.run(fn, PAGE);
    await vi.advanceTimersByTimeAsync(2 * MINUTE - 1);
    expect(fn).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);

    await expect(turn).resolves.toBe('ok');
    expect(fn).toHaveBeenCalledTimes(2);
    expect(retryAfter.pauseMs).toHaveBeenCalledWith('120', T0);
  });

  it('repeats the request as soon as the pause ends, without a page gap', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(1); // a 12 s page gap
    retryAfter.pauseMs.mockReturnValue(1000);
    await gate.run(request, 'https://tp.example/other/page');
    await vi.advanceTimersByTimeAsync(12_000);
    const fn = vi
      .fn<() => Promise<string>>()
      .mockImplementationOnce(rateLimited('1'))
      .mockResolvedValue('ok');

    const turn = gate.run(fn, PAGE);
    await vi.advanceTimersByTimeAsync(999);
    expect(fn).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    await expect(turn).resolves.toBe('ok');
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it('without a usable Retry-After, pauses 1, 2, 5, then 10 minutes for each further 429 in a row', async () => {
    const fn = limitedThenOk(5);

    const turn = gate.run(fn, PAGE);
    const pauses = [1, 2, 5, 10, 10];
    for (const [i, minutes] of pauses.entries()) {
      await vi.advanceTimersByTimeAsync(minutes * MINUTE - 1);
      expect(fn).toHaveBeenCalledTimes(i + 1);
      await vi.advanceTimersByTimeAsync(1);
      expect(fn).toHaveBeenCalledTimes(i + 2);
    }
    await expect(turn).resolves.toBe('ok');
  });

  it('gives up on the sixth 429 in a row with TpRateLimitedError, retryable when that last pause ends', async () => {
    const fn = vi.fn<() => Promise<string>>().mockImplementation(rateLimited());

    const turn = gate.run(fn, PAGE);
    const outcome = expect(turn).rejects.toBeInstanceOf(TpRateLimitedError);
    await vi.advanceTimersByTimeAsync(28 * MINUTE);
    await outcome;

    expect(fn).toHaveBeenCalledTimes(6);
    await expect(turn).rejects.toMatchObject({
      retryAt: new Date(T0 + 38 * MINUTE),
      answeredByTp: true,
    });
  });

  it('holds queued requests back until the pause after a given-up request ends', async () => {
    const fn = vi.fn<() => Promise<string>>().mockImplementation(rateLimited());

    const first = gate.run(fn, PAGE);
    const given = expect(first).rejects.toBeInstanceOf(TpRateLimitedError);
    const next = gate.run(request, PAGE);
    await vi.advanceTimersByTimeAsync(28 * MINUTE);
    await given;

    await vi.advanceTimersByTimeAsync(10 * MINUTE - 1);
    expect(request).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await expect(next).resolves.toBe('ok');
  });

  it('holds queued requests back while an earlier request waits out a pause', async () => {
    const first = gate.run(limitedThenOk(1), PAGE);
    const next = gate.run(request, PAGE);

    await vi.advanceTimersByTimeAsync(MINUTE - 1);
    expect(request).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await expect(first).resolves.toBe('ok');
    await expect(next).resolves.toBe('ok');
  });

  it('keeps counting 429s in a row across requests until a success', async () => {
    const firstFn = vi
      .fn<() => Promise<string>>()
      .mockImplementationOnce(rateLimited())
      .mockResolvedValue('ok');
    const first = gate.run(firstFn, PAGE);
    await vi.advanceTimersByTimeAsync(MINUTE);
    await first;

    const second = vi
      .fn<() => Promise<string>>()
      .mockImplementationOnce(rateLimited())
      .mockResolvedValue('ok');
    const turn = gate.run(second, PAGE);
    await vi.advanceTimersByTimeAsync(2 * MINUTE - 1);
    expect(second).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    await turn;
    expect(second).toHaveBeenCalledTimes(2);
  });

  it('starts from 1 minute again after a successful response', async () => {
    const first = gate.run(limitedThenOk(1), PAGE);
    await vi.advanceTimersByTimeAsync(MINUTE);
    await first;

    const second = limitedThenOk(1);
    const turn = gate.run(second, PAGE);
    await vi.advanceTimersByTimeAsync(MINUTE - 1);
    expect(second).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    await turn;
    expect(second).toHaveBeenCalledTimes(2);
  });

  it('never counts a 429 as a block: no TpBlockedError, and a later 403 backs off from 5 minutes', async () => {
    const turn = gate.run(limitedThenOk(1), PAGE);
    await vi.advanceTimersByTimeAsync(MINUTE);
    await expect(turn).resolves.toBe('ok');

    const block = gate.block();
    expect(block).not.toBeInstanceOf(TpRateLimitedError);
    expect(block).toBeInstanceOf(TpBlockedError);
    expect(block.retryAt).toEqual(new Date(T0 + MINUTE + 5 * MINUTE));
  });

  it('throws the 403 back-off for a 403 on the retry after a 429, and leaves no 429 pause behind', async () => {
    const fn = vi
      .fn<() => Promise<string>>()
      .mockImplementationOnce(rateLimited())
      .mockImplementationOnce(() => Promise.reject(gate.block()));
    const turn = gate.run(fn, PAGE);
    const outcome = expect(turn).rejects.toMatchObject({
      retryAt: new Date(T0 + MINUTE + 5 * MINUTE),
      answeredByTp: true,
    });
    await vi.advanceTimersByTimeAsync(MINUTE);
    await outcome;
    await expect(turn).rejects.toBeInstanceOf(TpBlockedError);
    await expect(turn).rejects.not.toBeInstanceOf(TpRateLimitedError);
    expect(fn).toHaveBeenCalledTimes(2);

    await vi.advanceTimersByTimeAsync(5 * MINUTE);
    await expect(gate.run(request, PAGE)).resolves.toBe('ok');
    const laterBlock = gate.block();
    expect(laterBlock.retryAt).toEqual(new Date(T0 + 6 * MINUTE + 15 * MINUTE));
  });

  it('does not reset the 403 back-off progression: a 403 after an intervening 429 backs off 15 minutes', async () => {
    const firstBlock = gate.block();
    expect(firstBlock.retryAt).toEqual(new Date(T0 + 5 * MINUTE));
    await vi.advanceTimersByTimeAsync(5 * MINUTE);

    const fn = vi
      .fn<() => Promise<string>>()
      .mockImplementationOnce(rateLimited())
      .mockImplementationOnce(() => Promise.reject(gate.block()));
    const turn = gate.run(fn, PAGE);
    const outcome = expect(turn).rejects.toMatchObject({
      retryAt: new Date(T0 + 5 * MINUTE + MINUTE + 15 * MINUTE),
    });
    await vi.advanceTimersByTimeAsync(MINUTE);
    await outcome;
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it('logs each pause with its length', async () => {
    retryAfter.pauseMs.mockReturnValue(2 * MINUTE);
    const turn = gate.run(limitedThenOk(1), PAGE);
    await vi.advanceTimersByTimeAsync(2 * MINUTE);
    await turn;

    expect(Logger.prototype.warn).toHaveBeenCalledWith(
      'TP answered HTTP 429 Too Many Requests; pausing every request to TP for 120 s, until 2026-09-29T12:02:00.000Z',
    );
  });
});
