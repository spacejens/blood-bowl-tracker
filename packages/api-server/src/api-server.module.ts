import {
  AdvancementsModule,
  BountiesModule,
  CoachesModule,
  CompetitionGroupsModule,
  CompetitionsModule,
  CuratedAdvancementOrderModule,
  ErasModule,
  ExternalSystemsModule,
  KeywordsModule,
  LeaguesModule,
  ManualImportBatchesModule,
  MatchesModule,
  MatchEventsModule,
  PlayerFillModule,
  PlayerSkillsModule,
  PlayersModule,
  PositionRulesSetKeywordsModule,
  PositionRulesSetSkillCategoriesModule,
  PositionRulesSetSkillsModule,
  PositionRulesSetsModule,
  PositionsModule,
  RacesModule,
  RulesSetsModule,
  SkillRulesSetsModule,
  SkillsModule,
  SppModule,
  TeamsModule,
  TrophiesModule,
  TrophyAwardsModule,
} from '@blood-bowl-tracker/game-data';
import { GameEventsModule } from '@blood-bowl-tracker/game-events';
import {
  TpCompetitionModule,
  TpMatchModule,
  TpOfficialTeamsModule,
  TpRosterModule,
} from '@blood-bowl-tracker/import-tp-server';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';

import { ApiTokenAuthService } from './api-token-auth.service';
import { CuratedEntityRoutesService } from './curated-entity-routes.service';
import { MatchRoutesService } from './match-routes.service';
import { PlayerRoutesService } from './player-routes.service';
import { PlayerSkillsSyncRouterService } from './player-skills-sync-router.service';
import { RpcMiddleware } from './rpc.middleware';
import { RPC_ROUTER } from './rpc-router.token';
import { RpcRouterFactoryService } from './rpc-router-factory.service';
import { RulesSetRoutesService } from './rules-set-routes.service';
import { TpRoutesService } from './tp-routes.service';
import { UpsertHandlerService } from './upsert-handler.service';

@Module({
  imports: [
    ConfigModule,
    GameEventsModule,
    BountiesModule,
    CoachesModule,
    ExternalSystemsModule,
    LeaguesModule,
    RacesModule,
    RulesSetsModule,
    ErasModule,
    PositionsModule,
    TeamsModule,
    CompetitionGroupsModule,
    CompetitionsModule,
    MatchesModule,
    PlayersModule,
    PlayerFillModule,
    MatchEventsModule,
    PositionRulesSetsModule,
    PositionRulesSetSkillsModule,
    PositionRulesSetKeywordsModule,
    PositionRulesSetSkillCategoriesModule,
    PlayerSkillsModule,
    CuratedAdvancementOrderModule,
    SkillsModule,
    SkillRulesSetsModule,
    KeywordsModule,
    ManualImportBatchesModule,
    SppModule,
    AdvancementsModule,
    TrophiesModule,
    TrophyAwardsModule,
    TpRosterModule,
    TpMatchModule,
    TpCompetitionModule,
    TpOfficialTeamsModule,
  ],
  providers: [
    ApiTokenAuthService,
    ErrorLogService,
    RpcRouterFactoryService,
    CuratedEntityRoutesService,
    PlayerRoutesService,
    RulesSetRoutesService,
    MatchRoutesService,
    TpRoutesService,
    PlayerSkillsSyncRouterService,
    UpsertHandlerService,
    {
      provide: RPC_ROUTER,
      useFactory: (factory: RpcRouterFactoryService) => factory.build(),
      inject: [RpcRouterFactoryService],
    },
  ],
})
export class ApiServerModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(RpcMiddleware).forRoutes('*splat');
  }
}
