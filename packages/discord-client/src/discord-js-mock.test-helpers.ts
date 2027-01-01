import type * as DiscordJs from 'discord.js';
import { vi } from 'vitest';

/**
 * Test-only helper. Do not import from production code.
 *
 * `DiscordRestFactoryService` constructs discord.js `REST` clients, and the
 * specs hand the gateway `Client` to the module through the
 * `DISCORD_GATEWAY_CLIENT` token. Both come from the set built here, so the
 * specs replace the whole `discord.js` module:
 *
 * ```ts
 * vi.mock('discord.js', async () =>
 *   (await import('./discord-js-mock.test-helpers.js')).discordJsModuleMock(),
 * );
 * ```
 *
 * The mocked `Client` and `REST` constructors return the set most recently
 * built by `installDiscordJsMocks()`, which each spec calls in its
 * `beforeEach` before compiling the service. Every test therefore gets brand
 * new, inert `vi.fn()`s with no implementation left over from an earlier
 * test; each spec stubs the behaviour it needs itself. Each spec also calls
 * `resetDiscordJsMocks()` in its `afterEach`, so a spec that forgets
 * `installDiscordJsMocks()` fails loudly instead of reusing the previous
 * test's set.
 *
 * This module must not import `discord.js` statically: it is loaded from
 * inside the module mock's factory. `discordJsModuleMock()` reads the real
 * module through `vi.importActual`, which bypasses the mock.
 */

type MockFn = ReturnType<typeof vi.fn>;

export interface MockChannel {
  isSendable: MockFn;
  send: MockFn;
}

export interface MockClient {
  channels: { fetch: MockFn };
  application: { commands: { set: MockFn } };
  once: MockFn;
  on: MockFn;
  off: MockFn;
  login: MockFn;
  destroy: MockFn;
  user: { tag: string | undefined };
}

export interface MockRest {
  setToken: MockFn;
  post: MockFn;
  get: MockFn;
  delete: MockFn;
  patch: MockFn;
}

export interface DiscordJsMocks {
  client: MockClient;
  channel: MockChannel;
  rest: MockRest;
}

/**
 * Stands in for discord.js's `DiscordAPIError` in the mocked module, so a
 * spec can make an interaction call reject with a Discord API error of a
 * given JSON error code and have the service's `instanceof` check match it.
 */
export class MockDiscordAPIError extends Error {
  constructor(readonly code: number) {
    super(`Discord API error ${code}`);
  }
}

/** The current test's set; assigned by `installDiscordJsMocks()` and cleared by
 * `resetDiscordJsMocks()`. */
let installed: DiscordJsMocks | undefined;

function current(): DiscordJsMocks {
  if (installed === undefined) {
    throw new Error(
      'installDiscordJsMocks() must run before DiscordClientService is built',
    );
  }
  return installed;
}

/**
 * Builds a fresh set of discord.js mocks and makes it the set the mocked
 * `Client` and `REST` constructors return.
 */
export function installDiscordJsMocks(): DiscordJsMocks {
  installed = {
    client: {
      channels: { fetch: vi.fn() },
      application: { commands: { set: vi.fn() } },
      once: vi.fn(),
      on: vi.fn(),
      off: vi.fn(),
      login: vi.fn(),
      destroy: vi.fn(),
      user: { tag: 'test-bot#0001' },
    },
    channel: { isSendable: vi.fn(), send: vi.fn() },
    rest: {
      setToken: vi.fn(),
      post: vi.fn(),
      get: vi.fn(),
      delete: vi.fn(),
      patch: vi.fn(),
    },
  };
  return installed;
}

/** Discards the current set, so the mocked constructors throw until reinstalled. */
export function resetDiscordJsMocks(): void {
  installed = undefined;
}

/**
 * The replacement `discord.js` module, for a spec's `vi.mock` factory. The
 * text formatters are the real ones, so specs assert the genuine markup.
 */
export async function discordJsModuleMock(): Promise<Record<string, unknown>> {
  const { userMention } = await vi.importActual<typeof DiscordJs>('discord.js');
  return {
    userMention,
    Client: vi.fn(function () {
      return current().client;
    }),
    REST: vi.fn(function () {
      return current().rest;
    }),
    // A distinguishable fake route, so tests can assert the right endpoint was
    // targeted without depending on discord-api-types' real route building.
    Routes: {
      channel: vi.fn((id: string) => `/fake/channels/${id}`),
      channelMessages: vi.fn((id: string) => `/fake/channels/${id}/messages`),
      channelMessage: vi.fn(
        (channelId: string, messageId: string) =>
          `/fake/channels/${channelId}/messages/${messageId}`,
      ),
      threads: vi.fn((id: string) => `/fake/channels/${id}/threads`),
    },
    GatewayIntentBits: { Guilds: 1, GuildMessages: 512, MessageContent: 32768 },
    // Real discord-api-types values, so assertions can compare against the
    // genuine enum members the service passes to Discord.
    InteractionContextType: { Guild: 0, BotDM: 1, PrivateChannel: 2 },
    ApplicationIntegrationType: { GuildInstall: 0, UserInstall: 1 },
    MessageFlags: { Ephemeral: 64, SuppressEmbeds: 4 },
    ApplicationCommandOptionType: { String: 3 },
    ComponentType: {
      ActionRow: 1,
      Button: 2,
      MediaGallery: 12,
      Collapsible: 24,
    },
    ChannelType: {
      GuildText: 0,
      GuildAnnouncement: 5,
      GuildForum: 15,
      GuildMedia: 16,
    },
    ButtonStyle: { Secondary: 2 },
    PermissionFlagsBits: {
      SendMessages: 2048n,
      SendMessagesInThreads: 274877906944n,
    },
    DiscordAPIError: MockDiscordAPIError,
    RESTJSONErrorCodes: {
      MissingAccess: 50001,
      UnknownChannel: 10003,
      UnknownMessage: 10008,
      UnknownWebhook: 10015,
      MissingPermissions: 50013,
      InvalidWebhookToken: 50027,
      InvalidActionOnArchivedThread: 50083,
      InteractionHasAlreadyBeenAcknowledged: 40060,
    },
  };
}
