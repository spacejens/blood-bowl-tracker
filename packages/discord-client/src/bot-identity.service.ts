import { Inject, Injectable } from '@nestjs/common';
import type { Client } from 'discord.js';

import { DISCORD_GATEWAY_CLIENT } from './gateway-client';

/**
 * Who the bot is on Discord, for what it does in its own name, such as a
 * nomination it makes itself.
 */
@Injectable()
export class BotIdentityService {
  constructor(
    @Inject(DISCORD_GATEWAY_CLIENT) private readonly client: Client,
  ) {}

  /**
   * The bot's own user id. Known only once the gateway connection is ready,
   * so it throws on a standby machine and during startup.
   */
  userId(): string {
    const { user } = this.client;
    if (user === null) {
      throw new Error(
        "The bot's own user id is unknown until it has connected to Discord",
      );
    }
    return user.id;
  }
}
