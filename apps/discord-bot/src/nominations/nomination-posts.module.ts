import { NominationRecordsModule } from '@blood-bowl-tracker/game-data';
import {
  NominationsQueriesModule,
  PlayerContextNamesModule,
  PlayersQueriesModule,
} from '@blood-bowl-tracker/game-data-queries';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Module } from '@nestjs/common';

import { DatabaseTimeoutService } from '../database-timeout.service';
import { InsightsModule } from '../insights/insights.module';
import { TpLinksModule } from '../tp-links/tp-links.module';
import { NominationMessageService } from './nomination-message.service';
import { NominationPostsService } from './nomination-posts.service';
import { NominationTextModule } from './nomination-text.module';

/**
 * Making and removing nominations, with their posts in the nominations
 * channel. `ChannelMessageService` and `DiscordBotConfigService` come from
 * `@Global()` modules `AppModule` registers. `InsightsModule` supplies the
 * post's drill-down button and `TpLinksModule` its links to TP.
 */
@Module({
  imports: [
    NominationRecordsModule,
    NominationsQueriesModule,
    PlayerContextNamesModule,
    PlayersQueriesModule,
    InsightsModule,
    TpLinksModule,
    NominationTextModule,
  ],
  providers: [
    NominationPostsService,
    NominationMessageService,
    DatabaseTimeoutService,
    ErrorLogService,
  ],
  exports: [NominationPostsService, NominationTextModule],
})
export class NominationPostsModule {}
