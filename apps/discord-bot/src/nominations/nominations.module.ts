import { NominationVotingModule } from '@blood-bowl-tracker/game-data';
import {
  NominationsQueriesModule,
  PlayerContextNamesModule,
} from '@blood-bowl-tracker/game-data-queries';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Module } from '@nestjs/common';

import { DatabaseTimeoutService } from '../database-timeout.service';
import { ClockService } from '../shared/clock.service';
import { NominationAnnouncementMessageService } from './nomination-announcement-message.service';
import { NominationAnnouncementsService } from './nomination-announcements.service';
import { NominationBallotContentService } from './nomination-ballot-content.service';
import { NominationBallotLayoutService } from './nomination-ballot-layout.service';
import { NominationBallotMessageService } from './nomination-ballot-message.service';
import { NominationBallotsService } from './nomination-ballots.service';
import { NominationDebugReporterService } from './nomination-debug-reporter.service';
import { NominationStageCheckService } from './nomination-stage-check.service';
import { NominationStageTimerService } from './nomination-stage-timer.service';
import { NominationTextModule } from './nomination-text.module';
import { NominationVoteCloserService } from './nomination-vote-closer.service';

/**
 * The nomination stage check with its vote closing, announcements and voting
 * ballots, for whatever needs to run it. The root module also stops and awaits the
 * announcements at shutdown. The clock that runs the check on a schedule is
 * provided by the root module instead, where the scheduler registry is
 * available. What a live import does for nominations is in
 * `NominationImportModule`. `ChannelMessageService` and
 * `DiscordBotConfigService` come from `@Global()` modules `AppModule`
 * registers.
 */
@Module({
  imports: [
    NominationVotingModule,
    NominationsQueriesModule,
    PlayerContextNamesModule,
    NominationTextModule,
  ],
  providers: [
    NominationStageCheckService,
    NominationStageTimerService,
    NominationAnnouncementsService,
    NominationAnnouncementMessageService,
    NominationBallotsService,
    NominationBallotContentService,
    NominationBallotMessageService,
    NominationBallotLayoutService,
    NominationDebugReporterService,
    NominationVoteCloserService,
    ClockService,
    DatabaseTimeoutService,
    ErrorLogService,
  ],
  exports: [
    NominationStageCheckService,
    NominationAnnouncementsService,
    NominationDebugReporterService,
  ],
})
export class NominationsModule {}
