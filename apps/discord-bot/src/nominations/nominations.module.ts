import { NominationStagesModule } from '@blood-bowl-tracker/game-data';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Module } from '@nestjs/common';

import { ClockService } from '../shared/clock.service';
import { NominationStageCheckService } from './nomination-stage-check.service';

/**
 * The nomination stage check, for whatever needs to run it. The clock that
 * runs it on a schedule is provided by the root module instead, where the
 * scheduler registry is available.
 */
@Module({
  imports: [NominationStagesModule],
  providers: [NominationStageCheckService, ClockService, ErrorLogService],
  exports: [NominationStageCheckService],
})
export class NominationsModule {}
