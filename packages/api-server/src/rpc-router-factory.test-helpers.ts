import type { contract } from '@blood-bowl-tracker/api-contract';
import {
  BountiesService,
  CoachesService,
  CompetitionGroupsService,
  CompetitionsService,
  ErasService,
  KeywordsService,
  LeaguesService,
  MatchesService,
  MatchEventsService,
  PlayersService,
  PositionsService,
  RacesService,
  RulesSetsService,
  SkillsService,
  TeamsService,
  TrophiesService,
} from '@blood-bowl-tracker/game-data';
import { Test } from '@nestjs/testing';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import type { ImplementedContractRouter } from './contract-router.types';
import { CuratedEntityRoutesService } from './curated-entity-routes.service';
import { MatchRoutesService } from './match-routes.service';
import { PlayerRoutesService } from './player-routes.service';
import { RpcRouterFactoryService } from './rpc-router-factory.service';
import { RulesSetRoutesService } from './rules-set-routes.service';
import { TpRoutesService } from './tp-routes.service';
import { UpsertHandlerService } from './upsert-handler.service';

export interface RouterHarnessMocks {
  bountiesService: MockProxy<BountiesService>;
  coachesService: MockProxy<CoachesService>;
  leaguesService: MockProxy<LeaguesService>;
  racesService: MockProxy<RacesService>;
  rulesSetsService: MockProxy<RulesSetsService>;
  erasService: MockProxy<ErasService>;
  positionsService: MockProxy<PositionsService>;
  skillsService: MockProxy<SkillsService>;
  keywordsService: MockProxy<KeywordsService>;
  teamsService: MockProxy<TeamsService>;
  trophiesService: MockProxy<TrophiesService>;
  competitionGroupsService: MockProxy<CompetitionGroupsService>;
  competitionsService: MockProxy<CompetitionsService>;
  matchesService: MockProxy<MatchesService>;
  playersService: MockProxy<PlayersService>;
  matchEventsService: MockProxy<MatchEventsService>;
  curatedEntityRoutes: MockProxy<CuratedEntityRoutesService>;
  playerRoutes: MockProxy<PlayerRoutesService>;
  rulesSetRoutes: MockProxy<RulesSetRoutesService>;
  matchRoutes: MockProxy<MatchRoutesService>;
  tpRoutes: MockProxy<TpRoutesService>;
}

export interface RouterHarness {
  router: ImplementedContractRouter<typeof contract>;
  factory: RpcRouterFactoryService;
  mocks: RouterHarnessMocks;
}

/**
 * Builds the real router with every injected collaborator mocked except
 * `UpsertHandlerService`, which is pure and dependency-free (only exception
 * classification), so passing it real carries none of the coupling risk the
 * "never pass a real collaborator" rule guards against. Its own behavior is
 * covered by `upsert-handler.service.spec.ts`.
 *
 * The hand-written route services (`CuratedEntityRoutesService`,
 * `PlayerRoutesService`, `RulesSetRoutesService`, `MatchRoutesService` and
 * `TpRoutesService`) are mocked like any other collaborator: their
 * handlers call I/O-bearing game-data and TP import services, so they are no
 * pure chain. Specs built on this harness therefore assert two things only:
 * the behavior of the routes `RpcRouterFactoryService` builds itself with its
 * generic builders, and where `build()` places each block a route service
 * returns. Each route service's handlers are covered by its own spec.
 *
 * `router` is built once from unstubbed route-service mocks, whose methods
 * answer `undefined`. A placement spec stubs a route-service method first and
 * then calls `factory.build()` for a router that carries the stubbed block.
 */
export async function createRouterHarness(): Promise<RouterHarness> {
  const mocks = {
    bountiesService: mock<BountiesService>(),
    coachesService: mock<CoachesService>(),
    leaguesService: mock<LeaguesService>(),
    racesService: mock<RacesService>(),
    rulesSetsService: mock<RulesSetsService>(),
    erasService: mock<ErasService>(),
    positionsService: mock<PositionsService>(),
    skillsService: mock<SkillsService>(),
    keywordsService: mock<KeywordsService>(),
    teamsService: mock<TeamsService>(),
    trophiesService: mock<TrophiesService>(),
    competitionGroupsService: mock<CompetitionGroupsService>(),
    competitionsService: mock<CompetitionsService>(),
    matchesService: mock<MatchesService>(),
    playersService: mock<PlayersService>(),
    matchEventsService: mock<MatchEventsService>(),
    curatedEntityRoutes: mock<CuratedEntityRoutesService>(),
    playerRoutes: mock<PlayerRoutesService>(),
    rulesSetRoutes: mock<RulesSetRoutesService>(),
    matchRoutes: mock<MatchRoutesService>(),
    tpRoutes: mock<TpRoutesService>(),
  };

  const moduleRef = await Test.createTestingModule({
    providers: [
      RpcRouterFactoryService,
      { provide: BountiesService, useValue: mocks.bountiesService },
      { provide: CoachesService, useValue: mocks.coachesService },
      { provide: LeaguesService, useValue: mocks.leaguesService },
      { provide: RacesService, useValue: mocks.racesService },
      { provide: RulesSetsService, useValue: mocks.rulesSetsService },
      { provide: ErasService, useValue: mocks.erasService },
      { provide: PositionsService, useValue: mocks.positionsService },
      { provide: SkillsService, useValue: mocks.skillsService },
      { provide: KeywordsService, useValue: mocks.keywordsService },
      { provide: TeamsService, useValue: mocks.teamsService },
      { provide: TrophiesService, useValue: mocks.trophiesService },
      {
        provide: CompetitionGroupsService,
        useValue: mocks.competitionGroupsService,
      },
      { provide: CompetitionsService, useValue: mocks.competitionsService },
      { provide: MatchesService, useValue: mocks.matchesService },
      { provide: PlayersService, useValue: mocks.playersService },
      { provide: MatchEventsService, useValue: mocks.matchEventsService },
      {
        provide: CuratedEntityRoutesService,
        useValue: mocks.curatedEntityRoutes,
      },
      { provide: PlayerRoutesService, useValue: mocks.playerRoutes },
      { provide: RulesSetRoutesService, useValue: mocks.rulesSetRoutes },
      { provide: MatchRoutesService, useValue: mocks.matchRoutes },
      { provide: TpRoutesService, useValue: mocks.tpRoutes },
      UpsertHandlerService,
    ],
  }).compile();

  const factory = moduleRef.get(RpcRouterFactoryService);
  return { router: factory.build(), factory, mocks };
}
