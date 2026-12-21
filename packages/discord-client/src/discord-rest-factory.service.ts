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

/**
 * The one place a discord.js `REST` client is built, so the bot and the CLI
 * tools reach Discord with the same API version, timeout and request
 * strategy. Every call builds a new client. A caller that wants discord.js's
 * rate-limit tracking to span several requests keeps the client it got.
 */
@Injectable()
export class DiscordRestFactoryService {
  create(token: string): REST {
    // Node's global fetch rather than discord.js's default undici request
    // strategy. The cast bridges the DOM and undici `RequestInit` typings,
    // which describe the same request.
    return new REST({
      version: DISCORD_API_VERSION,
      timeout: REQUEST_TIMEOUT_MS,
      makeRequest: fetch as unknown as RESTOptions['makeRequest'],
    }).setToken(token);
  }
}
