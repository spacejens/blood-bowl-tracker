import { BountiesModule } from '@blood-bowl-tracker/game-data';
import { BountiesQueriesModule } from '@blood-bowl-tracker/game-data-queries';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Module } from '@nestjs/common';

import { InsightsModule } from '../insights/insights.module';
import { BountyAnnouncementService } from './bounty-announcement.service';
import { BountyAnnouncementMessageService } from './bounty-announcement-message.service';

/**
 * The bounties-channel announcement of each player's active bounties.
 *
 * `BountiesModule` (game-data) stores the announcement's message id and
 * `BountiesQueriesModule` reads the bounties and that id. `InsightsModule`
 * supplies the player lookup (`PlayersQueriesService`) and the drill-down
 * buttons and number formatting the message uses. `ChannelMessageService`
 * and `DiscordBotConfigService` come from `@Global()` modules `AppModule`
 * registers. `ErrorLogService` is dependency-free and logs failed refreshes.
 */
@Module({
  imports: [BountiesModule, BountiesQueriesModule, InsightsModule],
  providers: [
    BountyAnnouncementService,
    BountyAnnouncementMessageService,
    ErrorLogService,
  ],
  exports: [BountyAnnouncementService],
})
export class BountyAnnouncementsModule {}
