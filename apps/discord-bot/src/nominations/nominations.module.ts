import { NominationStagesModule } from '@blood-bowl-tracker/game-data';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Module } from '@nestjs/common';

import { DatabaseTimeoutService } from '../database-timeout.service';
import { ClockService } from '../shared/clock.service';
import { NominationStageCheckService } from './nomination-stage-check.service';
import { NominationStageTimerService } from './nomination-stage-timer.service';

/**
 * The nomination stage check, for whatever needs to run it. The clock that
 * runs it on a schedule is provided by the root module instead, where the
 * scheduler registry is available. What a live import does for nominations is
 * in `NominationImportModule`, which needs Discord.
 */
@Module({
  imports: [NominationStagesModule],
  providers: [
    NominationStageCheckService,
    NominationStageTimerService,
    ClockService,
    DatabaseTimeoutService,
    ErrorLogService,
  ],
  exports: [NominationStageCheckService],
})
export class NominationsModule {}
