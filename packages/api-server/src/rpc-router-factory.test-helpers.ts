import {
  AdvancementCostsService,
  BountiesService,
  CoachesService,
  CompetitionGroupsService,
  CompetitionsService,
  ErasService,
  ExternalSystemsService,
  KeywordsService,
  LeaguesService,
  ManualImportBatchesService,
  MatchesService,
  MatchEventsService,
  MatchOutcomesService,
  MissingTrophyAwardsService,
  PlayerFillReductionsRecordService,
  PlayerFillService,
  PlayerLastingInjuryBackfillService,
  PlayerSkillsService,
  PlayersService,
  PositionRulesSetKeywordsService,
  PositionRulesSetSkillCategoriesService,
  PositionRulesSetSkillsService,
  PositionRulesSetsService,
  PositionsService,
  RacesService,
  RulesSetsService,
  SkillRulesSetsService,
  SkillsService,
  SppAdjustmentsService,
  SppAwardValuesService,
  TeamsService,
  TrophiesService,
  TrophyAwardsService,
} from '@blood-bowl-tracker/game-data';
import {
  TpCompetitionImportService,
  TpMatchImportService,
  TpOfficialTeamsImportService,
  TpRosterImportService,
} from '@blood-bowl-tracker/import-tp-live';
import { Test } from '@nestjs/testing';
import { mock } from 'vitest-mock-extended';

import { CuratedEntityRoutesService } from './curated-entity-routes.service';
import { MatchRoutesService } from './match-routes.service';
import { PlayerRoutesService } from './player-routes.service';
import { PlayerSkillsSyncRouterService } from './player-skills-sync-router.service';
import { RpcRouterFactoryService } from './rpc-router-factory.service';
import { RulesSetRoutesService } from './rules-set-routes.service';
import { TpLiveRoutesService } from './tp-live-routes.service';
import { UpsertHandlerService } from './upsert-handler.service';

/**
 * Builds the real router with every `game-data` / `import-tp-live` service
 * and `PlayerSkillsSyncRouterService` mocked. Two kinds of provider are real:
 *
 * - `UpsertHandlerService`: pure and dependency-free, only exception
 *   classification, so passing it real carries none of the coupling risk the
 *   "never pass a real collaborator" rule guards against. Its own behavior is
 *   covered by `upsert-handler.service.spec.ts`.
 * - The hand-written route services (`CuratedEntityRoutesService`,
 *   `PlayerRoutesService`, `RulesSetRoutesService` and their siblings): pure
 *   route assembly that only hands requests to the mocked services above and
 *   to `UpsertHandlerService`. Passing them real lets these specs keep
 *   exercising `build()`'s output end to end. Each route service's own
 *   handlers are covered in isolation by its own spec.
 */
export async function createRouterHarness() {
  const mocks = {
    bountiesService: mock<BountiesService>(),
    coachesService: mock<CoachesService>(),
    externalSystemsService: mock<ExternalSystemsService>(),
    leaguesService: mock<LeaguesService>(),
    manualImportBatchesService: mock<ManualImportBatchesService>(),
    racesService: mock<RacesService>(),
    rulesSetsService: mock<RulesSetsService>(),
    erasService: mock<ErasService>(),
    positionsService: mock<PositionsService>(),
    positionRulesSetsService: mock<PositionRulesSetsService>(),
    positionRulesSetSkillsService: mock<PositionRulesSetSkillsService>(),
    positionRulesSetKeywordsService: mock<PositionRulesSetKeywordsService>(),
    positionRulesSetSkillCategoriesService:
      mock<PositionRulesSetSkillCategoriesService>(),
    playerSkillsService: mock<PlayerSkillsService>(),
    playerSkillsSyncRouter: mock<PlayerSkillsSyncRouterService>(),
    skillsService: mock<SkillsService>(),
    keywordsService: mock<KeywordsService>(),
    skillRulesSetsService: mock<SkillRulesSetsService>(),
    teamsService: mock<TeamsService>(),
    trophiesService: mock<TrophiesService>(),
    trophyAwardsService: mock<TrophyAwardsService>(),
    missingTrophyAwardsService: mock<MissingTrophyAwardsService>(),
    competitionGroupsService: mock<CompetitionGroupsService>(),
    competitionsService: mock<CompetitionsService>(),
    matchesService: mock<MatchesService>(),
    matchOutcomesService: mock<MatchOutcomesService>(),
    playersService: mock<PlayersService>(),
    matchEventsService: mock<MatchEventsService>(),
    sppAdjustmentsService: mock<SppAdjustmentsService>(),
    sppAwardValuesService: mock<SppAwardValuesService>(),
    advancementCostsService: mock<AdvancementCostsService>(),
    playerLastingInjuryBackfillService:
      mock<PlayerLastingInjuryBackfillService>(),
    playerFillService: mock<PlayerFillService>(),
    playerFillReductionsRecordService:
      mock<PlayerFillReductionsRecordService>(),
    tpRosterImportService: mock<TpRosterImportService>(),
    tpMatchImportService: mock<TpMatchImportService>(),
    tpCompetitionImportService: mock<TpCompetitionImportService>(),
    tpOfficialTeamsImportService: mock<TpOfficialTeamsImportService>(),
  };

  const moduleRef = await Test.createTestingModule({
    providers: [
      RpcRouterFactoryService,
      CuratedEntityRoutesService,
      PlayerRoutesService,
      RulesSetRoutesService,
      MatchRoutesService,
      TpLiveRoutesService,
      { provide: BountiesService, useValue: mocks.bountiesService },
      { provide: CoachesService, useValue: mocks.coachesService },
      {
        provide: ExternalSystemsService,
        useValue: mocks.externalSystemsService,
      },
      { provide: LeaguesService, useValue: mocks.leaguesService },
      {
        provide: ManualImportBatchesService,
        useValue: mocks.manualImportBatchesService,
      },
      { provide: RacesService, useValue: mocks.racesService },
      { provide: RulesSetsService, useValue: mocks.rulesSetsService },
      { provide: ErasService, useValue: mocks.erasService },
      { provide: PositionsService, useValue: mocks.positionsService },
      {
        provide: PositionRulesSetsService,
        useValue: mocks.positionRulesSetsService,
      },
      {
        provide: PositionRulesSetSkillsService,
        useValue: mocks.positionRulesSetSkillsService,
      },
      {
        provide: PositionRulesSetKeywordsService,
        useValue: mocks.positionRulesSetKeywordsService,
      },
      {
        provide: PositionRulesSetSkillCategoriesService,
        useValue: mocks.positionRulesSetSkillCategoriesService,
      },
      { provide: PlayerSkillsService, useValue: mocks.playerSkillsService },
      {
        provide: PlayerSkillsSyncRouterService,
        useValue: mocks.playerSkillsSyncRouter,
      },
      { provide: SkillsService, useValue: mocks.skillsService },
      { provide: KeywordsService, useValue: mocks.keywordsService },
      {
        provide: SkillRulesSetsService,
        useValue: mocks.skillRulesSetsService,
      },
      { provide: TeamsService, useValue: mocks.teamsService },
      { provide: TrophiesService, useValue: mocks.trophiesService },
      { provide: TrophyAwardsService, useValue: mocks.trophyAwardsService },
      {
        provide: MissingTrophyAwardsService,
        useValue: mocks.missingTrophyAwardsService,
      },
      {
        provide: CompetitionGroupsService,
        useValue: mocks.competitionGroupsService,
      },
      { provide: CompetitionsService, useValue: mocks.competitionsService },
      { provide: MatchesService, useValue: mocks.matchesService },
      { provide: MatchOutcomesService, useValue: mocks.matchOutcomesService },
      { provide: PlayersService, useValue: mocks.playersService },
      { provide: MatchEventsService, useValue: mocks.matchEventsService },
      {
        provide: SppAdjustmentsService,
        useValue: mocks.sppAdjustmentsService,
      },
      {
        provide: SppAwardValuesService,
        useValue: mocks.sppAwardValuesService,
      },
      {
        provide: AdvancementCostsService,
        useValue: mocks.advancementCostsService,
      },
      {
        provide: PlayerLastingInjuryBackfillService,
        useValue: mocks.playerLastingInjuryBackfillService,
      },
      { provide: PlayerFillService, useValue: mocks.playerFillService },
      {
        provide: PlayerFillReductionsRecordService,
        useValue: mocks.playerFillReductionsRecordService,
      },
      {
        provide: TpRosterImportService,
        useValue: mocks.tpRosterImportService,
      },
      {
        provide: TpMatchImportService,
        useValue: mocks.tpMatchImportService,
      },
      {
        provide: TpCompetitionImportService,
        useValue: mocks.tpCompetitionImportService,
      },
      {
        provide: TpOfficialTeamsImportService,
        useValue: mocks.tpOfficialTeamsImportService,
      },
      UpsertHandlerService,
    ],
  }).compile();

  return { router: moduleRef.get(RpcRouterFactoryService).build(), mocks };
}
