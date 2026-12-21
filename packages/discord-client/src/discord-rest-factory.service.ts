import { Injectable } from '@nestjs/common';
import { REST, type RESTOptions } from 'discord.js';

/** The Discord API version every client is built for. */
const DISCORD_API_VERSION = '10';

/**
 * discord.js aborts an attempt whose response headers take longer than this,
 * and retries an aborted attempt (3 times by default). It does not bound
 * reading the response body, which only Undici's inactivity timeout limits.
 */
const REQUEST_TIMEOUT_MS = 30_000;

/** discord.js's request function, as `REST` takes it. */
type MakeRequest = RESTOptions['makeRequest'];

/**
 * The one place a discord.js `REST` client is built, so the bot and the CLI
 * tools reach Discord with the same API version, timeout and request
 * strategy. Every call builds a new client. A caller that wants discord.js's
 * rate-limit tracking to span several requests keeps the client it got.
 */
@Injectable()
export class DiscordRestFactoryService {
  create(token: string): REST {
    return new REST({
      version: DISCORD_API_VERSION,
      timeout: REQUEST_TIMEOUT_MS,
      makeRequest: (...args) => this.fetchWithRetryableResets(...args),
    }).setToken(token);
  }

  /**
   * Node's global fetch rather than discord.js's default undici request
   * strategy. The cast bridges the DOM and undici `RequestInit` typings,
   * which describe the same request. fetch reports a reset connection as a
   * `TypeError("fetch failed")` whose `cause` holds the `ECONNRESET` code,
   * while discord.js decides whether to retry from the thrown error itself,
   * so a reset is rethrown with that code on the error discord.js reads.
   */
  private async fetchWithRetryableResets(
    ...args: Parameters<MakeRequest>
  ): ReturnType<MakeRequest> {
    try {
      return await (fetch as unknown as MakeRequest)(...args);
    } catch (error) {
      if (this.isConnectionReset(error)) {
        throw Object.assign(new Error('Connection reset (ECONNRESET)'), {
          code: 'ECONNRESET',
          cause: error,
        });
      }
      throw error;
    }
  }

  private isConnectionReset(error: unknown): boolean {
    return (
      error instanceof Error &&
      (error.cause as { code?: unknown } | undefined)?.code === 'ECONNRESET'
    );
  }
}
