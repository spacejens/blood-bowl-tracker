import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { Mock } from 'vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ScrapeTpModule } from './scrape-tp.module';
import { TpBlockedError } from './tp-blocked.error';
import { TpFetcherService } from './tp-fetcher.service';
import { TpRateLimitedError } from './tp-rate-limited.error';

function response(
  status: number,
  body: string,
  headers: Record<string, string> = {},
): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers(headers),
    text: () => Promise.resolve(body),
  } as unknown as Response;
}

/**
 * Compiles the real ScrapeTpModule — the real fetcher and the real gate —
 * per CLAUDE.md's module-composition exception, to verify every session the
 * fetcher creates shares the module's one gate. Only global fetch is stubbed.
 */
describe('ScrapeTpModule', () => {
  let fetcher: TpFetcherService;
  let fetchMock: Mock<typeof fetch>;

  beforeEach(async () => {
    fetchMock = vi.fn<typeof fetch>().mockResolvedValue(response(200, '{}'));
    vi.stubGlobal('fetch', fetchMock);
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const moduleRef = await Test.createTestingModule({
      imports: [ScrapeTpModule],
    }).compile();
    fetcher = moduleRef.get(TpFetcherService);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("paces a new session's first request against another session's last", async () => {
    vi.spyOn(Math, 'random').mockReturnValue(1); // 12 s
    await fetcher.createSession().fetch('https://tp.example/api/a', {
      referer: 'https://tp.example/page/a',
    });

    const other = fetcher.createSession().fetch('https://tp.example/api/b', {
      referer: 'https://tp.example/page/b',
    });
    await vi.advanceTimersByTimeAsync(11_999);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    await other;
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('sends the API calls of one page load back to back', async () => {
    const referer = 'https://tp.example/page/a';
    const session = fetcher.createSession();
    await session.fetch('https://tp.example/api/a', { referer });

    const second = session.fetch('https://tp.example/api/a/rounds', {
      referer,
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await second;
  });

  it('fails every session at once, without contacting TP, after one session is blocked', async () => {
    fetchMock.mockResolvedValueOnce(response(403, 'Access denied.'));
    await expect(
      fetcher.createSession().fetch('https://tp.example/api/a'),
    ).rejects.toBeInstanceOf(TpBlockedError);

    await expect(
      fetcher.createSession().fetch('https://tp.example/api/b'),
    ).rejects.toBeInstanceOf(TpBlockedError);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('waits out a 429 for as long as Retry-After says, then gets the same request through', async () => {
    fetchMock
      .mockResolvedValueOnce(response(429, '', { 'retry-after': '60' }))
      .mockResolvedValueOnce(response(200, '{"id":1}'));

    const result = fetcher.createSession().fetch('https://tp.example/api/a');
    await vi.advanceTimersByTimeAsync(59_999);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);

    await expect(result).resolves.toEqual({ id: 1 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('gives up a request answered 429 six times in a row, sending nothing during the pauses', async () => {
    const start = Date.now();
    fetchMock.mockResolvedValue(response(429, ''));

    const result = fetcher.createSession().fetch('https://tp.example/api/a');
    const outcome = expect(result).rejects.toBeInstanceOf(TpRateLimitedError);
    const pauses = [1, 2, 5, 10, 10];
    for (const [i, minutes] of pauses.entries()) {
      await vi.advanceTimersByTimeAsync(minutes * 60_000 - 1);
      expect(fetchMock).toHaveBeenCalledTimes(i + 1);
      await vi.advanceTimersByTimeAsync(1);
    }
    await outcome;

    expect(fetchMock).toHaveBeenCalledTimes(6);
    await expect(result).rejects.toMatchObject({
      retryAt: new Date(start + 38 * 60_000),
    });
  });
});
