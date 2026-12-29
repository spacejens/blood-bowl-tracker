import {
  CompetitionsModule,
  ExternalSystemsModule,
  NominationStagesModule,
} from '@blood-bowl-tracker/game-data';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Module } from '@nestjs/common';

import { DatabaseTimeoutService } from '../database-timeout.service';
import { ClockService } from '../shared/clock.service';
import { NominationAnnouncementMessageService } from './nomination-announcement-message.service';
import { NominationAnnouncementsService } from './nomination-announcements.service';
import { NominationImportService } from './nomination-import.service';
import { NominationStageCheckService } from './nomination-stage-check.service';
import { NominationStageTimerService } from './nomination-stage-timer.service';
import { NominationTextService } from './nomination-text.service';

/**
 * The nomination stage check with its announcements, for whatever needs to run
 * it, and what a live import does for nominations. The root module also stops
 * and awaits the announcements at shutdown. The clock that runs the
 * check on a schedule is provided by the root module instead, where the
 * scheduler registry is available. `ChannelMessageService` and
 * `DiscordBotConfigService` come from `@Global()` modules `AppModule`
 * registers.
 */
@Module({
  imports: [NominationStagesModule, ExternalSystemsModule, CompetitionsModule],
  providers: [
    NominationStageCheckService,
    NominationStageTimerService,
    NominationImportService,
    NominationAnnouncementsService,
    NominationAnnouncementMessageService,
    NominationTextService,
    ClockService,
    DatabaseTimeoutService,
    ErrorLogService,
  ],
  exports: [
    NominationStageCheckService,
    NominationImportService,
    NominationAnnouncementsService,
  ],
})
export class NominationsModule {}
