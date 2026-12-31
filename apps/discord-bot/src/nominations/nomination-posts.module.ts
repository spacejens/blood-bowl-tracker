import { NominationRecordsModule } from '@blood-bowl-tracker/game-data';
import {
  NominationsQueriesModule,
  PlayerContextNamesModule,
} from '@blood-bowl-tracker/game-data-queries';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Module } from '@nestjs/common';

import { InsightsModule } from '../insights/insights.module';
import { NominationMessageService } from './nomination-message.service';
import { NominationPostsService } from './nomination-posts.service';
import { NominationTextModule } from './nomination-text.module';
import { NominationTpLinksModule } from './nomination-tp-links.module';

/**
 * Making and removing nominations, with their posts in the nominations
 * channel. `ChannelMessageService` and `DiscordBotConfigService` come from
 * `@Global()` modules `AppModule` registers. `InsightsModule` supplies the
 * post's drill-down button and `NominationTpLinksModule` its links to TP.
 */
@Module({
  imports: [
    NominationRecordsModule,
    NominationsQueriesModule,
    PlayerContextNamesModule,
    InsightsModule,
    NominationTpLinksModule,
    NominationTextModule,
  ],
  providers: [
    NominationPostsService,
    NominationMessageService,
    ErrorLogService,
  ],
  exports: [NominationPostsService, NominationTextModule],
})
export class NominationPostsModule {}
