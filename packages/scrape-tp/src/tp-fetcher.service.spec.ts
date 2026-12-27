import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import type { Mock } from 'vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { TpBlockedError } from './tp-blocked.error';
import { TpFetcherService } from './tp-fetcher.service';
import { TpGateService } from './tp-gate.service';
import type { TpPowChallenge } from './tp-pow-challenge.service';
import { TpPowChallengeService } from './tp-pow-challenge.service';
import { TpRateLimitSignal } from './tp-rate-limit-signal';

const URL_A = 'https://tp.example/api/tournament/a';
const URL_B = 'https://tp.example/api/tournament/b';
const URL_C = 'https://tp.example/api/tournament/c';
const REFERER = 'https://tp.example/blood-bowl/a/news';
// Matches any Chrome version, so refreshing the fetcher's user-agent needs no spec edit.
const MACOS_CHROME_USER_AGENT =
  /^Mozilla\/5\.0 \(Macintosh; Intel Mac OS X [\d_]+\) AppleWebKit\/537\.36 \(KHTML, like Gecko\) Chrome\/\d+\.0\.0\.0 Safari\/537\.36$/;

interface FakeResponseInit {
  status?: number;
  body?: string;
  setCookies?: string[];
  challenge?: string;
  retryAfter?: string;
}

/**
 * A stand-in for fetch's Response carrying only what TpFetcherService reads.
 * Built by hand rather than with `new Response(...)` so reading the body
 * involves no stream machinery that fake timers could stall.
 */
function fakeResponse(init: FakeResponseInit = {}): Response {
  const status = init.status ?? 200;
  const body = init.body ?? '{}';
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers([
      ...(init.setCookies ?? []).map((c): [string, string] => [
        'set-cookie',
        c,
      ]),
      ...(init.challenge === undefined
        ? []
        : [['x-tp-pow-challenge', init.challenge] as [string, string]]),
      ...(init.retryAfter === undefined
        ? []
        : [['retry-after', init.retryAfter] as [string, string]]),
    ]),
    text: () => Promise.resolve(body),
  } as unknown as Response;
}

describe('TpFetcherService', () => {
  let service: TpFetcherService;
  let fetchMock: Mock<typeof fetch>;
  let gate: MockProxy<TpGateService>;
  let pow: MockProxy<TpPowChallengeService>;
  const BLOCKED = new TpBlockedError(new Date('2026-09-29T12:05:00.000Z'));
  const RATE_LIMITED = new TpRateLimitSignal('120');

  function sentHeaders(callIndex: number): Record<string, string> {
    return defined(fetchMock.mock.calls[callIndex])[1]?.headers as Record<
      string,
      string
    >;
  }

  beforeEach(async () => {
    fetchMock = vi.fn<typeof fetch>();
    fetchMock.mockResolvedValue(fakeResponse());
    vi.stubGlobal('fetch', fetchMock);
    gate = mock<TpGateService>();
    gate.run.mockImplementation((request) => request());
    gate.block.mockReturnValue(BLOCKED);
    gate.rateLimited.mockReturnValue(RATE_LIMITED);
    pow = mock<TpPowChallengeService>();
    const moduleRef = await Test.createTestingModule({
      providers: [
        TpFetcherService,
        { provide: TpGateService, useValue: gate },
        { provide: TpPowChallengeService, useValue: pow },
      ],
    }).compile();
    service = moduleRef.get(TpFetcherService);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  describe('a request', () => {
    it('returns the response body parsed as JSON', async () => {
      fetchMock.mockResolvedValue(fakeResponse({ body: '{"id":18442}' }));

      await expect(service.createSession().fetch(URL_A)).resolves.toEqual({
        id: 18442,
      });
    });

    it('sends a GET with the full browser-like header set and the given referer', async () => {
      await service.createSession().fetch(URL_A, { referer: REFERER });

      expect(fetchMock).toHaveBeenCalledWith(
        URL_A,
        expect.objectContaining({ method: 'GET' }),
      );
      expect(defined(fetchMock.mock.calls[0])[1]).not.toHaveProperty('body');
      expect(sentHeaders(0)).toEqual({
        accept: 'application/json, text/plain, */*',
        'accept-language': 'en',
        'content-type': 'application/json',
        priority: 'u=1, i',
        'sec-fetch-dest': 'empty',
        'sec-fetch-mode': 'cors',
        'sec-fetch-site': 'same-origin',
        'x-requested-with': 'XMLHttpRequest',
        'user-agent': expect.stringMatching(MACOS_CHROME_USER_AGENT) as string,
        referer: REFERER,
      });
    });

    it('sends no referer header when none is given', async () => {
      await service.createSession().fetch(URL_A);

      expect(sentHeaders(0)).not.toHaveProperty('referer');
    });

    it('passes a non-GET method and its body through', async () => {
      await service
        .createSession()
        .fetch(URL_A, { method: 'POST', body: '{"q":1}' });

      expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({
        method: 'POST',
        body: '{"q":1}',
      });
    });

    it('throws naming the URL and status on a non-2xx response other than 403 or 429, without retrying or blocking', async () => {
      fetchMock.mockResolvedValue(fakeResponse({ status: 500, body: 'oops' }));

      await expect(service.createSession().fetch(URL_A)).rejects.toThrow(
        `TP request to ${URL_A} failed with status 500`,
      );
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(gate.block).not.toHaveBeenCalled();
      expect(gate.rateLimited).not.toHaveBeenCalled();
      expect(gate.succeeded).not.toHaveBeenCalled();
    });

    it("hands a 429's Retry-After to the gate and throws the gate's signal, without recording a block", async () => {
      fetchMock.mockResolvedValue(
        fakeResponse({ status: 429, retryAfter: '120' }),
      );

      await expect(service.createSession().fetch(URL_A)).rejects.toBe(
        RATE_LIMITED,
      );
      expect(gate.rateLimited).toHaveBeenCalledWith('120');
      expect(gate.block).not.toHaveBeenCalled();
      expect(gate.succeeded).not.toHaveBeenCalled();
    });

    it('hands the gate no Retry-After when a 429 has none', async () => {
      fetchMock.mockResolvedValue(fakeResponse({ status: 429 }));

      await expect(service.createSession().fetch(URL_A)).rejects.toBe(
        RATE_LIMITED,
      );
      expect(gate.rateLimited).toHaveBeenCalledWith(null);
    });

    it('waits for the 429 body cancellation before handing it to the gate', async () => {
      let finishCancel: () => void = () => undefined;
      const cancel = vi.fn(
        () =>
          new Promise<void>((resolve) => {
            finishCancel = resolve;
          }),
      );
      fetchMock.mockResolvedValue(
        Object.assign(fakeResponse({ status: 429, retryAfter: '120' }), {
          body: { cancel },
        }),
      );

      const result = service.createSession().fetch(URL_A);
      const rejected = expect(result).rejects.toBe(RATE_LIMITED);
      await vi.waitFor(() => {
        expect(cancel).toHaveBeenCalledTimes(1);
      });
      await Promise.resolve();
      expect(gate.rateLimited).not.toHaveBeenCalled();

      finishCancel();

      await rejected;
      expect(gate.rateLimited).toHaveBeenCalledWith('120');
    });

    it('cancels a 429 body before handing it to the gate, ignoring a failed cancel', async () => {
      const cancel = vi.fn().mockRejectedValue(new Error('already locked'));
      fetchMock.mockResolvedValue(
        Object.assign(fakeResponse({ status: 429 }), { body: { cancel } }),
      );

      await expect(service.createSession().fetch(URL_A)).rejects.toBe(
        RATE_LIMITED,
      );
      expect(cancel).toHaveBeenCalledTimes(1);
    });

    it('records a 403 as a TP block and throws the block error', async () => {
      fetchMock.mockResolvedValue(
        fakeResponse({ status: 403, body: 'Access denied.' }),
      );

      await expect(service.createSession().fetch(URL_A)).rejects.toBe(BLOCKED);
      expect(gate.block).toHaveBeenCalledTimes(1);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('records a 2xx response as a success with the gate', async () => {
      await service.createSession().fetch(URL_A);

      expect(gate.succeeded).toHaveBeenCalledTimes(1);
    });

    it('runs every request of every session through the gate', async () => {
      await service.createSession().fetch(URL_A);
      await service.createSession().fetch(URL_B);

      expect(gate.run).toHaveBeenCalledTimes(2);
    });

    it("hands the request's referer to the gate, which paces by page load", async () => {
      await service.createSession().fetch(URL_A, { referer: REFERER });
      await service.createSession().fetch(URL_B);

      expect(gate.run.mock.calls[0]?.[1]).toBe(REFERER);
      expect(defined(gate.run.mock.calls[1])[1]).toBeUndefined();
    });

    it('sends nothing to TP when the gate refuses the request', async () => {
      gate.run.mockRejectedValue(BLOCKED);

      await expect(service.createSession().fetch(URL_A)).rejects.toBe(BLOCKED);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('throws when a 2xx body is not valid JSON', async () => {
      fetchMock.mockResolvedValue(fakeResponse({ body: '<html></html>' }));

      await expect(service.createSession().fetch(URL_A)).rejects.toThrow(
        `TP request to ${URL_A} returned a body that is not valid JSON`,
      );
    });

    it('aborts a request that runs longer than 30 s, instead of hanging', async () => {
      const timeoutSpy = vi.spyOn(AbortSignal, 'timeout');

      await service.createSession().fetch(URL_A);

      expect(timeoutSpy).toHaveBeenCalledWith(30_000);
      expect(defined(fetchMock.mock.calls[0])[1]?.signal).toBe(
        defined(timeoutSpy.mock.results[0]).value,
      );
    });
  });

  describe('a proof-of-work challenge', () => {
    const CHALLENGE: TpPowChallenge = {
      nonce: 'n',
      expires: 1,
      difficulty: 4,
      proofTtlMinutes: 10,
      signature: 's',
    };

    function challenged(): Response {
      return fakeResponse({ status: 403, challenge: 'hdr' });
    }

    it('cancels the challenged response body before repeating the request', async () => {
      const cancel = vi.fn().mockResolvedValue(undefined);
      const first = Object.assign(challenged(), { body: { cancel } });
      fetchMock
        .mockResolvedValueOnce(first)
        .mockResolvedValueOnce(fakeResponse());

      await service.createSession().fetch(URL_A);

      expect(cancel).toHaveBeenCalledTimes(1);
    });

    it('still repeats the request when cancelling the challenged body rejects', async () => {
      const cancel = vi.fn().mockRejectedValue(new Error('already locked'));
      const first = Object.assign(challenged(), { body: { cancel } });
      fetchMock
        .mockResolvedValueOnce(first)
        .mockResolvedValueOnce(fakeResponse({ body: '{"id":2}' }));

      await expect(service.createSession().fetch(URL_A)).resolves.toEqual({
        id: 2,
      });
    });

    beforeEach(() => {
      pow.parse.mockReturnValue(CHALLENGE);
      pow.solve.mockResolvedValue('proof-1');
    });

    it('solves the challenge and repeats the request with the proof cookie and a retry header', async () => {
      fetchMock
        .mockResolvedValueOnce(challenged())
        .mockResolvedValueOnce(fakeResponse({ body: '{"id":1}' }));

      await expect(service.createSession().fetch(URL_A)).resolves.toEqual({
        id: 1,
      });

      expect(pow.parse).toHaveBeenCalledWith('hdr');
      expect(pow.solve).toHaveBeenCalledWith(CHALLENGE);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(sentHeaders(0)).not.toHaveProperty('x-tp-pow-retry');
      expect(sentHeaders(1)['x-tp-pow-retry']).toBe('1');
      expect(sentHeaders(1).cookie).toBe('tp-pow=proof-1');
      expect(gate.block).not.toHaveBeenCalled();
      expect(gate.run).toHaveBeenCalledTimes(1);
    });

    it("keeps the proof for the session's later requests, which then need no solving", async () => {
      const session = service.createSession();
      fetchMock
        .mockResolvedValueOnce(challenged())
        .mockResolvedValue(fakeResponse());

      await session.fetch(URL_A);
      await session.fetch(URL_B);

      expect(fetchMock).toHaveBeenCalledTimes(3);
      expect(sentHeaders(2).cookie).toBe('tp-pow=proof-1');
      expect(sentHeaders(2)).not.toHaveProperty('x-tp-pow-retry');
      expect(pow.solve).toHaveBeenCalledTimes(1);
    });

    it('solves a second challenge afresh, replacing the first proof, then succeeds', async () => {
      pow.solve
        .mockResolvedValueOnce('proof-1')
        .mockResolvedValueOnce('proof-2');
      fetchMock
        .mockResolvedValueOnce(challenged())
        .mockResolvedValueOnce(challenged())
        .mockResolvedValueOnce(fakeResponse());

      await service.createSession().fetch(URL_A);

      expect(sentHeaders(2)['x-tp-pow-retry']).toBe('2');
      expect(sentHeaders(2).cookie).toBe('tp-pow=proof-2');
    });

    it('records a block when the request is still refused after solving twice', async () => {
      fetchMock.mockResolvedValue(challenged());

      await expect(service.createSession().fetch(URL_A)).rejects.toBe(BLOCKED);

      expect(fetchMock).toHaveBeenCalledTimes(3);
      expect(pow.solve).toHaveBeenCalledTimes(2);
      expect(gate.block).toHaveBeenCalledTimes(1);
    });

    it('records a block without retrying when the challenge expired before it was solved', async () => {
      pow.solve.mockResolvedValue(undefined);
      fetchMock.mockResolvedValue(challenged());

      await expect(service.createSession().fetch(URL_A)).rejects.toBe(BLOCKED);

      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('records a block without retrying when the 403 carries no usable challenge', async () => {
      pow.parse.mockReturnValue(undefined);
      fetchMock.mockResolvedValue(fakeResponse({ status: 403 }));

      await expect(service.createSession().fetch(URL_A)).rejects.toBe(BLOCKED);

      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(pow.solve).not.toHaveBeenCalled();
    });
  });

  describe('cookies', () => {
    it("sends no cookie header on a session's first request", async () => {
      await service.createSession().fetch(URL_A);

      expect(sentHeaders(0)).not.toHaveProperty('cookie');
    });

    it('sends back cookies set by earlier responses in the same session', async () => {
      const session = service.createSession();
      fetchMock.mockResolvedValueOnce(
        fakeResponse({ setCookies: ['a=1; Path=/; HttpOnly', 'b=2'] }),
      );

      await session.fetch(URL_A);
      await session.fetch(URL_B);

      expect(sentHeaders(1).cookie).toBe('a=1; b=2');
    });

    it('replaces a cookie when a later response sets it again', async () => {
      const session = service.createSession();
      fetchMock
        .mockResolvedValueOnce(fakeResponse({ setCookies: ['a=1'] }))
        .mockResolvedValueOnce(fakeResponse({ setCookies: ['a=2'] }));

      await session.fetch(URL_A);
      await session.fetch(URL_B);
      await session.fetch(URL_C);

      expect(sentHeaders(2).cookie).toBe('a=2');
    });

    it('ignores a Set-Cookie header with no name=value pair', async () => {
      const session = service.createSession();
      fetchMock.mockResolvedValueOnce(
        fakeResponse({ setCookies: ['garbage', '=nameless', 'ok=1'] }),
      );

      await session.fetch(URL_A);
      await session.fetch(URL_B);

      expect(sentHeaders(1).cookie).toBe('ok=1');
    });

    it('trims whitespace around the cookie name and value', async () => {
      const session = service.createSession();
      fetchMock.mockResolvedValueOnce(
        fakeResponse({ setCookies: ['  a = 1 ; Path=/'] }),
      );

      await session.fetch(URL_A);
      await session.fetch(URL_B);

      expect(sentHeaders(1).cookie).toBe('a=1');
    });

    it('keeps cookies private to their own session', async () => {
      fetchMock.mockResolvedValueOnce(fakeResponse({ setCookies: ['a=1'] }));

      await service.createSession().fetch(URL_A);
      await service.createSession().fetch(URL_B);

      expect(sentHeaders(1)).not.toHaveProperty('cookie');
    });
  });
});
