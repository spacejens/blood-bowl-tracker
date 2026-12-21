import { DiscordRestFactoryModule } from '@blood-bowl-tracker/discord-client';
import { Module } from '@nestjs/common';

import { DiscordBotTokenService } from './discord-bot-token.service';
import { DiscordRestService } from './discord-rest.service';
import { ProductionAccessModule } from './production-access.module';

/**
 * Discord's REST API for the CLIs that call it. Kept out of
 * `ProductionAccessModule`, so only those CLIs resolve it. The client comes
 * from discord-client's `DiscordRestFactoryModule`, which needs no bot token
 * or gateway client.
 */
@Module({
  imports: [ProductionAccessModule, DiscordRestFactoryModule],
  providers: [DiscordBotTokenService, DiscordRestService],
  exports: [DiscordRestService],
})
export class DiscordRestModule {}
