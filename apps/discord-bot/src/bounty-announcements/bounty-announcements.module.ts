import { BountiesModule } from '@blood-bowl-tracker/game-data';
import { BountiesQueriesModule } from '@blood-bowl-tracker/game-data-queries';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Module } from '@nestjs/common';

import { InsightsModule } from '../insights/insights.module';
import { TpLinksModule } from '../tp-links/tp-links.module';
import { BountyAnnouncementService } from './bounty-announcement.service';
import { BountyAnnouncementMessageService } from './bounty-announcement-message.service';
import { BountyLinesService } from './bounty-lines.service';
import { BountyPayerService } from './bounty-payer.service';

/**
 * The bounties-channel announcement of each player's active bounties.
 *
 * `BountiesModule` (game-data) stores the announcement's message id and
 * `BountiesQueriesModule` reads the bounties and that id. `InsightsModule`
 * supplies the player lookup (`PlayersQueriesService`) and the drill-down
 * buttons and number formatting the message uses. `ChannelMessageService`
 * and `DiscordBotConfigService` come from `@Global()` modules `AppModule`
 * registers. `ErrorLogService` is dependency-free and logs failed refreshes.
 *
 * `TpLinksModule` supplies the Show in TP link.
 *
 * `BountyPayerService` names a bounty's payer for every bounty message and
 * command reply, so it is exported with the line formatting.
 */
@Module({
  imports: [
    BountiesModule,
    BountiesQueriesModule,
    InsightsModule,
    TpLinksModule,
  ],
  providers: [
    BountyAnnouncementService,
    BountyAnnouncementMessageService,
    BountyLinesService,
    BountyPayerService,
    ErrorLogService,
  ],
  exports: [BountyAnnouncementService, BountyLinesService, BountyPayerService],
})
export class BountyAnnouncementsModule {}
