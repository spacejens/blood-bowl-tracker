import {
  AdvancementsModule,
  CoachesModule,
  ErasModule,
  ExternalSystemsModule,
  KeywordsModule,
  PlayerSkillsModule,
  PlayersModule,
  PositionRulesSetsModule,
  PositionsModule,
  RacesModule,
  RulesSetsModule,
  SkillsModule,
  TeamsModule,
} from '@blood-bowl-tracker/game-data';
import { GameRulesModule } from '@blood-bowl-tracker/game-rules';
import { ImportSharedModule } from '@blood-bowl-tracker/import-shared';
import { ParseTpModule } from '@blood-bowl-tracker/parse-tp';
import { Module } from '@nestjs/common';

import { TpKeywordTargetDecoderService } from '../official-teams/tp-keyword-target-decoder.service';
import { TpOfficialKeywordCatalogService } from '../official-teams/tp-official-keyword-catalog.service';
import { TpSkillIdLookupService } from '../tp-skill-id-lookup.service';
import { TpAdvancementOrderService } from './players/tp-advancement-order.service';
import { TpAdvancementSyncService } from './players/tp-advancement-sync.service';
import { TpCharacteristicIncreasesService } from './players/tp-characteristic-increases.service';
import { TpJourneymanService } from './players/tp-journeyman.service';
import { TpLastingInjuryBuilderService } from './players/tp-lasting-injury-builder.service';
import { TpMercenaryCharacteristicsService } from './players/tp-mercenary-characteristics.service';
import { TpMercenaryRaceErasSyncService } from './players/tp-mercenary-race-eras-sync.service';
import { TpPlayerCharacteristicsBuilderService } from './players/tp-player-characteristics-builder.service';
import { TpPlayerPositionService } from './players/tp-player-position.service';
import { TpPlayerStatusService } from './players/tp-player-status.service';
import { TpRosterPlayerSkillsService } from './players/tp-roster-player-skills.service';
import { TpRosterPlayersImportService } from './players/tp-roster-players-import.service';
import { TpRosterSkillIdsService } from './players/tp-roster-skill-ids.service';
import { TpTeamUpsertService } from './team/tp-team-upsert.service';
import { TpRosterContextService } from './tp-roster-context.service';
import { TpRosterImportService } from './tp-roster-import.service';

/**
 * Imports one TP roster straight into the database through
 * packages/game-data. packages/api-server imports it to implement
 * `tpRosters.import`; ImportTpServerModule imports it for the live import.
 * Both sync the roster players' skills and characteristic increases
 * (reading the curated keyword catalogue for Hatred/Animosity targets) and
 * deduce the order of advancements through AdvancementsModule.
 * The importing app provides packages/db's `DB`.
 */
@Module({
  imports: [
    ParseTpModule,
    ImportSharedModule,
    GameRulesModule,
    CoachesModule,
    ErasModule,
    ExternalSystemsModule,
    KeywordsModule,
    PlayerSkillsModule,
    PlayersModule,
    PositionRulesSetsModule,
    PositionsModule,
    RacesModule,
    RulesSetsModule,
    SkillsModule,
    AdvancementsModule,
    TeamsModule,
  ],
  providers: [
    TpRosterImportService,
    TpRosterContextService,
    TpTeamUpsertService,
    TpRosterPlayersImportService,
    TpPlayerPositionService,
    TpMercenaryCharacteristicsService,
    TpMercenaryRaceErasSyncService,
    TpCharacteristicIncreasesService,
    TpPlayerCharacteristicsBuilderService,
    TpLastingInjuryBuilderService,
    TpPlayerStatusService,
    TpJourneymanService,
    TpRosterPlayerSkillsService,
    TpAdvancementOrderService,
    TpAdvancementSyncService,
    TpRosterSkillIdsService,
    TpSkillIdLookupService,
    TpOfficialKeywordCatalogService,
    TpKeywordTargetDecoderService,
  ],
  exports: [TpRosterImportService],
})
export class TpRosterModule {}
