import { Module } from '@nestjs/common';

import { CompetitionTypeService } from './competition-type.service';
import { ImportResultService } from './import-result.service';
import { JourneymanRuleService } from './journeyman-rule.service';
import { MatchDateRangeService } from './match-date-range.service';
import { NameExternalIdService } from './name-external-id.service';
import { RosterCopyPrecedenceService } from './roster-copy-precedence.service';
import { TpPlayerFreshnessService } from './tp-player-freshness.service';
import { TpPlayoffShapeService } from './tp-playoff-shape.service';
import { UpsertRecorderService } from './upsert-recorder.service';

/**
 * The import rules both the client-side packages/import and the server-side
 * packages/import-tp-server must apply identically. Pure and I/O-free, so
 * either side can depend on it without gaining the other's dependencies.
 */
@Module({
  providers: [
    CompetitionTypeService,
    ImportResultService,
    JourneymanRuleService,
    MatchDateRangeService,
    NameExternalIdService,
    RosterCopyPrecedenceService,
    TpPlayerFreshnessService,
    TpPlayoffShapeService,
    UpsertRecorderService,
  ],
  exports: [
    CompetitionTypeService,
    ImportResultService,
    JourneymanRuleService,
    MatchDateRangeService,
    NameExternalIdService,
    RosterCopyPrecedenceService,
    TpPlayerFreshnessService,
    TpPlayoffShapeService,
    UpsertRecorderService,
  ],
})
export class ImportSharedModule {}
