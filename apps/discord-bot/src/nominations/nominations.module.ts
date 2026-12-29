import {
  NominationStagesModule,
  TrophyAwardsModule,
} from '@blood-bowl-tracker/game-data';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Module } from '@nestjs/common';

import { DatabaseTimeoutService } from '../database-timeout.service';
import { ClockService } from '../shared/clock.service';
import { NominationAnnouncementMessageService } from './nomination-announcement-message.service';
import { NominationAnnouncementsService } from './nomination-announcements.service';
import { NominationPostsModule } from './nomination-posts.module';
import { NominationStageCheckService } from './nomination-stage-check.service';
import { NominationStageTimerService } from './nomination-stage-timer.service';
import { NominationTextModule } from './nomination-text.module';
import { SeasonLeaderNominationsService } from './season-leader-nominations.service';
import { SeasonLeaderReasonService } from './season-leader-reason.service';

/**
 * The nomination stage check with its announcements and its nominations of
 * season leaders, for whatever needs to run it. The root module also stops the
 * announcements at shutdown, and awaits them and the leaders' posts. The clock
 * that runs the check on a schedule is provided by the root module instead,
 * where the scheduler registry is available. What a live import does for
 * nominations is in `NominationImportModule`. `ChannelMessageService`,
 * `BotIdentityService` and `DiscordBotConfigService` come from `@Global()`
 * modules `AppModule` registers.
 */
@Module({
  imports: [
    NominationStagesModule,
    TrophyAwardsModule,
    NominationPostsModule,
    NominationTextModule,
  ],
  providers: [
    NominationStageCheckService,
    NominationStageTimerService,
    NominationAnnouncementsService,
    NominationAnnouncementMessageService,
    SeasonLeaderNominationsService,
    SeasonLeaderReasonService,
    ClockService,
    DatabaseTimeoutService,
    ErrorLogService,
  ],
  exports: [
    NominationStageCheckService,
    NominationAnnouncementsService,
    SeasonLeaderNominationsService,
  ],
})
export class NominationsModule {}
