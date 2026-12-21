import { Test } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('discord.js', async () =>
  (await import('./discord-js-mock.test-helpers.js')).discordJsModuleMock(),
);

import { REST } from 'discord.js';

import type { DiscordJsMocks } from './discord-js-mock.test-helpers';
import {
  installDiscordJsMocks,
  resetDiscordJsMocks,
} from './discord-js-mock.test-helpers';
import { DiscordRestFactoryService } from './discord-rest-factory.service';

describe('DiscordRestFactoryService', () => {
  let service: DiscordRestFactoryService;
  let discord: DiscordJsMocks;

  beforeEach(async () => {
    // Clears call history on the module mock's own `REST` spy.
    vi.clearAllMocks();
    discord = installDiscordJsMocks();
    discord.rest.setToken.mockReturnValue(discord.rest);
    const moduleRef = await Test.createTestingModule({
      providers: [DiscordRestFactoryService],
    }).compile();
    service = moduleRef.get(DiscordRestFactoryService);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    resetDiscordJsMocks();
  });

  /** The `makeRequest` the factory handed to the `REST` constructor. */
  function makeRequest(): (url: string, init: object) => Promise<unknown> {
    service.create('my-token');
    const options = vi.mocked(REST).mock.calls[0]?.[0] as {
      makeRequest: (url: string, init: object) => Promise<unknown>;
    };
    return options.makeRequest;
  }

  it('builds a v10 client with a 30s timeout and its own request function', () => {
    service.create('my-token');

    expect(REST).toHaveBeenCalledWith({
      version: '10',
      timeout: 30_000,
      makeRequest: expect.any(Function) as unknown,
    });
  });

  it('sends requests through the global fetch and returns its response', async () => {
    const response = { status: 200 };
    const fetchMock = vi.fn().mockResolvedValue(response);
    vi.stubGlobal('fetch', fetchMock);

    const result = await makeRequest()('https://discord.test/api', {
      method: 'GET',
    });

    expect(fetchMock).toHaveBeenCalledWith('https://discord.test/api', {
      method: 'GET',
    });
    expect(result).toBe(response);
  });

  it('surfaces a connection reset hidden in the cause so discord.js retries it', async () => {
    const reset = Object.assign(new Error('read ECONNRESET'), {
      code: 'ECONNRESET',
    });
    const failure = new TypeError('fetch failed', { cause: reset });
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(failure));

    const error = await makeRequest()('https://discord.test/api', {}).catch(
      (caught: unknown) => caught,
    );

    expect(error).toMatchObject({ code: 'ECONNRESET', cause: failure });
    expect((error as Error).message).toContain('ECONNRESET');
  });

  it('rethrows any other failure unchanged', async () => {
    const failure = new TypeError('fetch failed', {
      cause: Object.assign(new Error('refused'), { code: 'ECONNREFUSED' }),
    });
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(failure));

    await expect(makeRequest()('https://discord.test/api', {})).rejects.toBe(
      failure,
    );
  });

  it('rethrows an abort without a cause unchanged, so discord.js still retries it', async () => {
    const abort = new DOMException('The operation was aborted', 'AbortError');
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(abort));

    await expect(makeRequest()('https://discord.test/api', {})).rejects.toBe(
      abort,
    );
  });

  it('rethrows a failure that is not an error object unchanged', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue('boom'));

    await expect(makeRequest()('https://discord.test/api', {})).rejects.toBe(
      'boom',
    );
  });

  it('authorizes the client with the given token and returns it', () => {
    const rest = service.create('my-token');

    expect(discord.rest.setToken).toHaveBeenCalledWith('my-token');
    expect(rest).toBe(discord.rest);
  });

  it('builds a new client on every call', () => {
    service.create('one');
    service.create('two');

    expect(REST).toHaveBeenCalledTimes(2);
  });
});
