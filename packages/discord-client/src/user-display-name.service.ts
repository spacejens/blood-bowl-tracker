import { Inject, Injectable } from '@nestjs/common';
import { Client, DiscordAPIError, RESTJSONErrorCodes } from 'discord.js';

import { DISCORD_GATEWAY_CLIENT } from './gateway-client';

/** Discord's answers to fetching a member who is not in the guild. */
const NOT_A_MEMBER_CODES: ReadonlySet<number | string> = new Set([
  RESTJSONErrorCodes.UnknownMember,
  RESTJSONErrorCodes.UnknownUser,
]);

/**
 * The name Discord shows for a user. Reads through the gateway client, which
 * needs no privileged intent to fetch one member at a time.
 */
@Injectable()
export class UserDisplayNameService {
  constructor(
    @Inject(DISCORD_GATEWAY_CLIENT) private readonly client: Client,
  ) {}

  /**
   * The user's display name in the guild, or their own (global display name,
   * else username) when there is no guild or they are not a member of it. Any
   * other failure is passed to the caller.
   */
  async displayName(userId: string, guildId: string | null): Promise<string> {
    if (guildId !== null) {
      const guild = await this.client.guilds.fetch(guildId);
      try {
        const member = await guild.members.fetch(userId);
        return member.displayName;
      } catch (error) {
        if (
          !(error instanceof DiscordAPIError) ||
          !NOT_A_MEMBER_CODES.has(error.code)
        ) {
          throw error;
        }
      }
    }
    const user = await this.client.users.fetch(userId);
    return user.displayName;
  }
}
