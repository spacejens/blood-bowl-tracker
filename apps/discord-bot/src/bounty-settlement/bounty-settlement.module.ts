import { BountiesModule } from '@blood-bowl-tracker/game-data';
import { BountiesQueriesModule } from '@blood-bowl-tracker/game-data-queries';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Module } from '@nestjs/common';

import { BountyAnnouncementsModule } from '../bounty-announcements/bounty-announcements.module';
import { InsightsModule } from '../insights/insights.module';
import { BountySettlementAnnouncerService } from './bounty-settlement-announcer.service';
import { BountySettlementMessageService } from './bounty-settlement-message.service';
import { BountySettlementRulesService } from './bounty-settlement-rules.service';
import { BountySettlementSubscriberService } from './bounty-settlement-subscriber.service';

/**
 * Settles bounties from game events and announces the settlements in the
 * bounties channel. `BountiesModule` (game-data) stores the settlements and
 * `BountiesQueriesModule` reads them back. `BountyAnnouncementsModule`
 * supplies the wanted announcement refresh and the shared bounty line
 * formatting; `InsightsModule` the player lookup, drill-down buttons and
 * number formatting, and, through its re-exports, `ErasQueriesService` and
 * `EraEndDateService`. `ChannelMessageService` and `DiscordBotConfigService`
 * come from `@Global()` modules `AppModule` registers.
 */
@Module({
  imports: [
    BountiesModule,
    BountiesQueriesModule,
    BountyAnnouncementsModule,
    InsightsModule,
  ],
  providers: [
    BountySettlementSubscriberService,
    BountySettlementRulesService,
    BountySettlementAnnouncerService,
    BountySettlementMessageService,
    ErrorLogService,
  ],
  exports: [BountySettlementSubscriberService],
})
export class BountySettlementModule {}
