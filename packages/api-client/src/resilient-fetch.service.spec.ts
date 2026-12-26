import { ApiUnreachableError } from '@blood-bowl-tracker/api-contract';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ResilientFetchService } from './resilient-fetch.service';

const makeRequest = (signal?: AbortSignal): Request =>
  new Request('http://localhost:3000/rpc', {
    method: 'POST',
    body: '{"input":1}',
    ...(signal !== undefined && { signal }),
  });

const makeResponse = (status: number): Response =>
  new Response('{}', { status });

describe('ResilientFetchService', () => {
  let service: ResilientFetchService;
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [ResilientFetchService],
    }).compile();
    service = moduleRef.get(ResilientFetchService);
    vi.useFakeTimers();
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('returns a first-attempt success without retrying', async () => {
    const response = makeResponse(200);
    fetchMock.mockResolvedValue(response);

    const result = await service.fetch(makeRequest(), {});

    expect(result).toBe(response);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('does not retry a 4xx response', async () => {
    const response = makeResponse(400);
    fetchMock.mockResolvedValue(response);

    const result = await service.fetch(makeRequest(), {});

    expect(result).toBe(response);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('does not retry a 3xx response', async () => {
    const response = makeResponse(302);
    fetchMock.mockResolvedValue(response);

    const result = await service.fetch(makeRequest(), {});

    expect(result).toBe(response);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('does not retry a bare 500 response', async () => {
    const response = makeResponse(500);
    fetchMock.mockResolvedValue(response);

    const result = await service.fetch(makeRequest(), {});

    expect(result).toBe(response);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('forwards the init options to fetch', async () => {
    fetchMock.mockResolvedValue(makeResponse(200));

    await service.fetch(makeRequest(), { redirect: 'manual' });

    const init = defined(fetchMock.mock.calls[0])[1] as RequestInit;
    expect(init.redirect).toBe('manual');
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it('bounds each attempt with a 180 second timeout signal', async () => {
    const timeoutSpy = vi.spyOn(AbortSignal, 'timeout');
    fetchMock.mockResolvedValue(makeResponse(200));

    await service.fetch(makeRequest(), {});

    expect(timeoutSpy).toHaveBeenCalledWith(180_000);
  });

  it('retries a thrown fetch error and returns the later success', async () => {
    const response = makeResponse(200);
    fetchMock
      .mockRejectedValueOnce(new Error('fetch failed'))
      .mockResolvedValue(response);

    const promise = service.fetch(makeRequest(), {});
    await vi.advanceTimersByTimeAsync(999);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1);

    await expect(promise).resolves.toBe(response);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('settles the backoff wait immediately when the caller aborts during it, without a further fetch attempt', async () => {
    const controller = new AbortController();
    fetchMock.mockResolvedValueOnce(makeResponse(503));

    const promise = service.fetch(makeRequest(controller.signal), {});
    promise.catch(() => undefined);

    await vi.advanceTimersByTimeAsync(500);
    controller.abort();
    await vi.advanceTimersByTimeAsync(0);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    await expect(promise).rejects.toBeInstanceOf(Error);
  });

  it('cancels the pending backoff timer when the caller aborts during it', async () => {
    const controller = new AbortController();
    fetchMock.mockResolvedValueOnce(makeResponse(503));

    const promise = service.fetch(makeRequest(controller.signal), {});
    promise.catch(() => undefined);

    await vi.advanceTimersByTimeAsync(500);
    // A count delta, not absolute counts, so other pending timers don't matter.
    const timersBeforeAbort = vi.getTimerCount();
    controller.abort();
    await vi.advanceTimersByTimeAsync(0);

    expect(vi.getTimerCount()).toBe(timersBeforeAbort - 1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await expect(promise).rejects.toBe(controller.signal.reason);
  });

  it('rejects immediately without waiting once the caller has already aborted', async () => {
    const controller = new AbortController();
    controller.abort();
    fetchMock.mockResolvedValueOnce(makeResponse(503));

    const promise = service.fetch(makeRequest(controller.signal), {});

    await expect(promise).rejects.toBeInstanceOf(Error);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('does not retry once the caller aborts the request', async () => {
    const controller = new AbortController();
    controller.abort();
    fetchMock.mockRejectedValue(new Error('aborted'));

    const promise = service.fetch(makeRequest(controller.signal), {});

    await expect(promise).rejects.toThrow('aborted');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('retries a 503 response and returns the later success', async () => {
    const response = makeResponse(200);
    fetchMock
      .mockResolvedValueOnce(makeResponse(503))
      .mockResolvedValue(response);

    const promise = service.fetch(makeRequest(), {});
    await vi.advanceTimersByTimeAsync(1000);

    await expect(promise).resolves.toBe(response);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('drains the body of a discarded retryable response', async () => {
    const discarded = makeResponse(503);
    const cancelSpy = vi.spyOn(discarded.body as ReadableStream, 'cancel');
    fetchMock
      .mockResolvedValueOnce(discarded)
      .mockResolvedValue(makeResponse(200));

    const promise = service.fetch(makeRequest(), {});
    await vi.advanceTimersByTimeAsync(1000);
    await promise;

    expect(cancelSpy).toHaveBeenCalledTimes(1);
  });

  it('retries anyway when draining a discarded response body rejects', async () => {
    const discarded = makeResponse(503);
    vi.spyOn(discarded.body as ReadableStream, 'cancel').mockRejectedValue(
      new Error('stream already errored'),
    );
    const response = makeResponse(200);
    fetchMock.mockResolvedValueOnce(discarded).mockResolvedValue(response);

    const promise = service.fetch(makeRequest(), {});
    await vi.advanceTimersByTimeAsync(1000);

    await expect(promise).resolves.toBe(response);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('never drains the body of the response it hands back to the caller', async () => {
    const returned = makeResponse(200);
    const cancelSpy = vi.spyOn(returned.body as ReadableStream, 'cancel');
    fetchMock.mockResolvedValue(returned);

    const result = await service.fetch(makeRequest(), {});

    expect(result).toBe(returned);
    expect(cancelSpy).not.toHaveBeenCalled();
  });

  it('never drains the final retryable response after six failed attempts', async () => {
    const finalResponse = makeResponse(503);
    const cancelSpy = vi.spyOn(finalResponse.body as ReadableStream, 'cancel');
    fetchMock
      .mockResolvedValueOnce(makeResponse(502))
      .mockResolvedValueOnce(makeResponse(503))
      .mockResolvedValueOnce(makeResponse(504))
      .mockResolvedValueOnce(makeResponse(502))
      .mockResolvedValueOnce(makeResponse(503))
      .mockResolvedValue(finalResponse);

    const promise = service.fetch(makeRequest(), {});
    await vi.advanceTimersByTimeAsync(31_000);
    await promise;

    expect(cancelSpy).not.toHaveBeenCalled();
  });

  it('sends a fresh, still-readable clone of the request on each attempt', async () => {
    fetchMock
      .mockRejectedValueOnce(new Error('fetch failed'))
      .mockResolvedValue(makeResponse(200));

    const promise = service.fetch(makeRequest(), {});
    await vi.advanceTimersByTimeAsync(1000);
    await promise;

    const first = defined(fetchMock.mock.calls[0])[0] as Request;
    const second = defined(fetchMock.mock.calls[1])[0] as Request;
    expect(second).not.toBe(first);
    await expect(second.text()).resolves.toBe('{"input":1}');
  });

  it('backs off 1s, 2s, 4s, 8s and 16s across five retries', async () => {
    fetchMock.mockRejectedValue(new Error('fetch failed'));

    const promise = service.fetch(makeRequest(), {});
    promise.catch(() => undefined);

    const schedule = [1000, 2000, 4000, 8000, 16000];
    let expectedCalls = 1;
    for (const backoffMs of schedule) {
      await vi.advanceTimersByTimeAsync(backoffMs - 1);
      expect(fetchMock).toHaveBeenCalledTimes(expectedCalls);
      await vi.advanceTimersByTimeAsync(1);
      expectedCalls += 1;
      expect(fetchMock).toHaveBeenCalledTimes(expectedCalls);
    }

    await expect(promise).rejects.toThrow('fetch failed');
    expect(fetchMock).toHaveBeenCalledTimes(6);
  });

  it('throws the last error after six failed attempts', async () => {
    fetchMock
      .mockRejectedValueOnce(new Error('first failure'))
      .mockRejectedValueOnce(new Error('second failure'))
      .mockRejectedValueOnce(new Error('third failure'))
      .mockRejectedValueOnce(new Error('fourth failure'))
      .mockRejectedValueOnce(new Error('fifth failure'))
      .mockRejectedValue(new Error('final failure'));

    const promise = service.fetch(makeRequest(), {});
    const assertion = expect(promise).rejects.toThrow('final failure');
    await vi.advanceTimersByTimeAsync(31_000);
    await assertion;

    expect(fetchMock).toHaveBeenCalledTimes(6);
  });

  it('returns the last retryable response after six failed attempts', async () => {
    const finalResponse = makeResponse(503);
    fetchMock
      .mockResolvedValueOnce(makeResponse(502))
      .mockResolvedValueOnce(makeResponse(503))
      .mockResolvedValueOnce(makeResponse(504))
      .mockResolvedValueOnce(makeResponse(502))
      .mockResolvedValueOnce(makeResponse(503))
      .mockResolvedValue(finalResponse);

    const promise = service.fetch(makeRequest(), {});
    await vi.advanceTimersByTimeAsync(31_000);

    await expect(promise).resolves.toBe(finalResponse);
    expect(fetchMock).toHaveBeenCalledTimes(6);
  });

  describe('when the API stays unreachable', () => {
    // Every retry delay together: 1 + 2 + 4 + 8 + 16 seconds.
    const ALL_BACKOFF_MS = 31_000;

    const settle = async (
      request: Request = makeRequest(),
    ): Promise<PromiseSettledResult<Response>> => {
      const [[result]] = await Promise.all([
        Promise.allSettled([service.fetch(request, {})]),
        vi.advanceTimersByTimeAsync(ALL_BACKOFF_MS),
      ]);
      return result;
    };

    const reasonOf = (result: PromiseSettledResult<Response>): unknown =>
      result.status === 'rejected' ? result.reason : undefined;

    it('rethrows the fetch error for two exhausted requests in a row and throws ApiUnreachableError on the third', async () => {
      const failure = new TypeError('fetch failed');
      fetchMock.mockRejectedValue(failure);

      const first = await settle();
      const second = await settle();
      const third = await settle();

      expect(reasonOf(first)).toBe(failure);
      expect(reasonOf(second)).toBe(failure);
      const unreachable = reasonOf(third);
      expect(unreachable).toBeInstanceOf(ApiUnreachableError);
      expect((unreachable as ApiUnreachableError).consecutiveFailures).toBe(3);
      expect((unreachable as ApiUnreachableError).cause).toBe(failure);
      expect(fetchMock).toHaveBeenCalledTimes(18);
    });

    it('fails every later request at once with the same error, without fetching', async () => {
      fetchMock.mockRejectedValue(new TypeError('fetch failed'));
      await settle();
      await settle();
      const unreachable = reasonOf(await settle());
      fetchMock.mockClear();

      await expect(service.fetch(makeRequest(), {})).rejects.toBe(unreachable);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('fails concurrent in-flight requests that exhaust after the breaker trips with the same error', async () => {
      fetchMock.mockRejectedValue(new TypeError('fetch failed'));
      await settle();
      await settle();

      const [[third, fourth]] = await Promise.all([
        Promise.allSettled([
          service.fetch(makeRequest(), {}),
          service.fetch(makeRequest(), {}),
        ]),
        vi.advanceTimersByTimeAsync(ALL_BACKOFF_MS),
      ]);

      expect(reasonOf(third)).toBeInstanceOf(ApiUnreachableError);
      expect(reasonOf(fourth)).toBe(reasonOf(third));
      expect(
        (reasonOf(fourth) as ApiUnreachableError).consecutiveFailures,
      ).toBe(3);
    });

    it('fails an in-flight request that exhausts after the breaker tripped with the stored error, even once another in-flight request has succeeded', async () => {
      const requestTo = (path: string): Request =>
        new Request(`http://localhost:3000${path}`, {
          method: 'POST',
          body: '{}',
        });
      let succeed!: (response: Response) => void;
      let failFirstAttempt!: (error: unknown) => void;
      let slowCalls = 0;
      fetchMock.mockImplementation((request: Request): unknown => {
        if (request.url.endsWith('/ok')) {
          return new Promise<Response>((resolve) => {
            succeed = resolve;
          });
        }
        if (request.url.endsWith('/slow') && slowCalls++ === 0) {
          return new Promise<Response>((_resolve, reject) => {
            failFirstAttempt = reject;
          });
        }
        return Promise.reject(new TypeError('fetch failed'));
      });
      const inFlightSuccess = service.fetch(requestTo('/ok'), {});
      const inFlightFailure = Promise.allSettled([
        service.fetch(requestTo('/slow'), {}),
      ]);
      await settle();
      await settle();
      const unreachable = reasonOf(await settle());
      expect(unreachable).toBeInstanceOf(ApiUnreachableError);

      succeed(makeResponse(200));
      await inFlightSuccess;
      failFirstAttempt(new TypeError('fetch failed'));
      const [[slowResult]] = await Promise.all([
        inFlightFailure,
        vi.advanceTimersByTimeAsync(ALL_BACKOFF_MS),
      ]);

      expect(reasonOf(slowResult)).toBe(unreachable);
    });

    it('counts a request whose every attempt got a gateway status, returning that response until the third', async () => {
      fetchMock.mockImplementation((): unknown =>
        Promise.resolve(makeResponse(503)),
      );

      const first = await settle();
      const second = await settle();
      const third = await settle();

      expect(first.status === 'fulfilled' && first.value.status).toBe(503);
      expect(second.status === 'fulfilled' && second.value.status).toBe(503);
      const unreachable = reasonOf(third);
      expect(unreachable).toBeInstanceOf(ApiUnreachableError);
      expect(
        ((unreachable as ApiUnreachableError).cause as Error).message,
      ).toBe('the API answered HTTP 503 on every attempt');
    });

    it.each([
      ['resolves', undefined],
      ['rejects', new Error('already errored')],
    ])(
      'cancels the final gateway response when the breaker trips and its cancel %s',
      async (_outcome, cancelFailure) => {
        fetchMock.mockImplementation((): unknown =>
          Promise.resolve(makeResponse(503)),
        );
        await settle();
        await settle();
        const finalResponse = makeResponse(503);
        const cancelSpy = vi.spyOn(
          finalResponse.body as ReadableStream,
          'cancel',
        );
        if (cancelFailure !== undefined) {
          cancelSpy.mockRejectedValue(cancelFailure);
        }
        fetchMock.mockReset();
        for (let attempt = 0; attempt < 5; attempt++) {
          fetchMock.mockResolvedValueOnce(makeResponse(503));
        }
        fetchMock.mockResolvedValue(finalResponse);

        const third = await settle();

        expect(reasonOf(third)).toBeInstanceOf(ApiUnreachableError);
        expect(cancelSpy).toHaveBeenCalledTimes(1);
      },
    );

    it.each([200, 302, 400, 500])(
      'starts counting again after a request the API answered with %i',
      async (status) => {
        const failure = new TypeError('fetch failed');
        fetchMock.mockRejectedValue(failure);
        await settle();
        await settle();
        fetchMock.mockResolvedValueOnce(makeResponse(status));
        const answered = await settle();

        const fourth = await settle();
        const fifth = await settle();

        expect(answered.status).toBe('fulfilled');
        expect(reasonOf(fourth)).toBe(failure);
        expect(reasonOf(fifth)).toBe(failure);
      },
    );

    it('neither counts nor resets on a request the caller aborted', async () => {
      const failure = new TypeError('fetch failed');
      fetchMock.mockRejectedValue(failure);
      await settle();
      const controller = new AbortController();
      controller.abort();
      const aborted = await settle(makeRequest(controller.signal));

      const second = await settle();
      const third = await settle();

      expect(aborted.status).toBe('rejected');
      expect(reasonOf(second)).toBe(failure);
      expect(reasonOf(third)).toBeInstanceOf(ApiUnreachableError);
    });
  });
});
