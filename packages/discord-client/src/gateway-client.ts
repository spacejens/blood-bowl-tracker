import { Client, GatewayIntentBits } from 'discord.js';

/**
 * The DI token of the one discord.js gateway `Client` the package's services
 * share: `DiscordClientService` logs it in and dispatches its events, and
 * `ChannelSetupCheckService` reads channels and permissions from it.
 */
export const DISCORD_GATEWAY_CLIENT = Symbol('DISCORD_GATEWAY_CLIENT');

/**
 * Builds the gateway client, as the module's `useFactory`. Building it opens
 * no connection: only `DiscordClientService.connect()` logs in, on the
 * machine that won leader election.
 *
 * GuildMessages delivers messageCreate at all; MessageContent is the
 * privileged intent that ungates the content and embeds of messages the bot
 * did not author. Both are needed to read another integration's webhook
 * posts, and MessageContent must additionally be enabled on the application
 * in the Discord Developer Portal — declaring it here without that toggle
 * enabled makes Discord reject the gateway connection outright (a
 * `DisallowedIntents` error), so the bot fails to connect at all, not just
 * receive stripped-down messages.
 */
export function createGatewayClient(): Client {
  return new Client({
    intents: [
      GatewayIntentBits.Guilds,
      GatewayIntentBits.GuildMessages,
      GatewayIntentBits.MessageContent,
    ],
  });
}
