import { Module } from '@nestjs/common';

import { DiscordRestFactoryService } from './discord-rest-factory.service';

/**
 * The REST client factory on its own, with no bot token or gateway client,
 * so a CLI can build Discord REST clients without `DiscordClientModule`.
 */
@Module({
  providers: [DiscordRestFactoryService],
  exports: [DiscordRestFactoryService],
})
export class DiscordRestFactoryModule {}
