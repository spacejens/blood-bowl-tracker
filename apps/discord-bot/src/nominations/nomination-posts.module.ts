import { NominationRecordsModule } from '@blood-bowl-tracker/game-data';
import {
  NominationsQueriesModule,
  PlayerContextNamesModule,
} from '@blood-bowl-tracker/game-data-queries';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Module } from '@nestjs/common';

import { NominationMessageService } from './nomination-message.service';
import { NominationPostsService } from './nomination-posts.service';
import { NominationTextService } from './nomination-text.service';

/**
 * Making and removing nominations, with their posts in the nominations
 * channel. Apart from `NominationsModule`, whose stage check needs nothing
 * from Discord. `ChannelMessageService` and `DiscordBotConfigService` come
 * from `@Global()` modules `AppModule` registers.
 */
@Module({
  imports: [
    NominationRecordsModule,
    NominationsQueriesModule,
    PlayerContextNamesModule,
  ],
  providers: [
    NominationPostsService,
    NominationMessageService,
    NominationTextService,
    ErrorLogService,
  ],
  exports: [NominationPostsService, NominationTextService],
})
export class NominationPostsModule {}
