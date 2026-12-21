import { vi } from 'vitest';

/**
 * Test-only helper. Do not import from production code.
 *
 * `DiscordRestService` gets its discord.js `REST` client from
 * `DiscordRestFactoryService`, which its spec mocks to return a client built
 * by `createMockRest()`. The spec still replaces the whole `discord.js`
 * module, for the routes and error classes the service uses:
 *
 * ```ts
 * vi.mock('discord.js', async () =>
 *   (await import('./discord-js-rest-mock.test-helpers.js')).discordJsModuleMock(),
 * );
 * ```
 *
 * This module must not import `discord.js`: it is loaded from inside the
 * module mock's factory.
 */

type MockFn = ReturnType<typeof vi.fn>;

export interface MockRest {
  get: MockFn;
}

/** A fresh, inert `REST` mock, so no test sees another test's stubs. */
export function createMockRest(): MockRest {
  return { get: vi.fn() };
}

/**
 * Stand-in for `@discordjs/rest`'s `DiscordAPIError`, with the same leading
 * constructor parameters, so the spec can build one through the (mocked)
 * `discord.js` import and the service's `instanceof` check matches it.
 */
class FakeDiscordAPIError extends Error {
  constructor(
    rawError: { message: string },
    public readonly code: number | string,
    public readonly status: number,
    public readonly method: string,
    public readonly url: string,
  ) {
    super(rawError.message);
  }
}

/**
 * Stand-in for `@discordjs/rest`'s `HTTPError`, which carries the status code
 * and uses only the status text as its message.
 */
class FakeHTTPError extends Error {
  constructor(
    public readonly status: number,
    statusText: string,
    public readonly method: string,
    public readonly url: string,
  ) {
    super(statusText);
  }
}

/** The replacement `discord.js` module, for the spec's `vi.mock` factory. */
export function discordJsModuleMock(): Record<string, unknown> {
  return {
    // Distinguishable fake routes, so tests can assert the right endpoint was
    // targeted without depending on discord-api-types' real route building.
    Routes: {
      channel: vi.fn((channelId: string) => `/fake/channels/${channelId}`),
      channelMessage: vi.fn(
        (channelId: string, messageId: string) =>
          `/fake/channels/${channelId}/messages/${messageId}`,
      ),
      channelMessages: vi.fn(
        (channelId: string) => `/fake/channels/${channelId}/messages`,
      ),
    },
    DiscordAPIError: FakeDiscordAPIError,
    HTTPError: FakeHTTPError,
  };
}
