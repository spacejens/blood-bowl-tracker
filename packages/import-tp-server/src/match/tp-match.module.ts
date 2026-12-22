import {
  CompetitionsModule,
  ExternalSystemsModule,
  MatchesModule,
  MatchEventsModule,
  PlayersModule,
  PositionRulesSetsModule,
  PositionsModule,
  TeamsModule,
} from '@blood-bowl-tracker/game-data';
import { ImportSharedModule } from '@blood-bowl-tracker/import-shared';
import { ParseTpModule } from '@blood-bowl-tracker/parse-tp';
import { Module } from '@nestjs/common';

import { TpAdminMatchEventBuilderService } from './events/tp-admin-match-event-builder.service';
import { TpMatchEventFieldsService } from './events/tp-match-event-fields.service';
import { TpMatchEventKindBuildersService } from './events/tp-match-event-kind-builders.service';
import { TpMatchEventsBuilderService } from './events/tp-match-events-builder.service';
import { TpMatchEventsCorrelationService } from './events/tp-match-events-correlation.service';
import { TpMatchEventsUpsertService } from './events/tp-match-events-upsert.service';
import { TpMatchCategoryService } from './tp-match-category.service';
import { TpMatchContextService } from './tp-match-context.service';
import { TpMatchIdentityService } from './tp-match-identity.service';
import { TpMatchImportService } from './tp-match-import.service';
import { TpMatchOutcomeService } from './tp-match-outcome.service';
import { TpMatchUpsertService } from './tp-match-upsert.service';
import { TpPlannedMatchUpsertService } from './tp-planned-match-upsert.service';
import { TpStarPlayerHiresService } from './tp-star-player-hires.service';

/**
 * Imports one TP match, with the star players its teams hired, straight
 * into the database through packages/game-data. packages/api-server imports
 * it to implement `tpMatches.import`; ImportTpServerModule imports it for the
 * live import. The importing app provides packages/db's `DB`.
 */
@Module({
  imports: [
    ParseTpModule,
    ImportSharedModule,
    CompetitionsModule,
    ExternalSystemsModule,
    MatchesModule,
    MatchEventsModule,
    PlayersModule,
    PositionRulesSetsModule,
    PositionsModule,
    TeamsModule,
  ],
  providers: [
    TpMatchImportService,
    TpMatchContextService,
    TpMatchUpsertService,
    TpMatchIdentityService,
    TpMatchCategoryService,
    TpMatchEventsUpsertService,
    TpMatchEventsBuilderService,
    TpMatchEventKindBuildersService,
    TpAdminMatchEventBuilderService,
    TpMatchEventFieldsService,
    TpMatchEventsCorrelationService,
    TpMatchOutcomeService,
    TpStarPlayerHiresService,
    TpPlannedMatchUpsertService,
  ],
  exports: [TpMatchImportService, TpPlannedMatchUpsertService],
})
export class TpMatchModule {}
