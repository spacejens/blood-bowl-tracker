import { contract } from '@blood-bowl-tracker/api-contract';
import {
  AdvancementCostsService,
  BountiesService,
  BountyUpsertConflictError,
  CoachesService,
  CoachUpsertConflictError,
  CompetitionGroupsService,
  CompetitionGroupUpsertConflictError,
  CompetitionsService,
  CompetitionUpsertConflictError,
  ErasService,
  EraUpsertConflictError,
  ExternalSystemsService,
  KeywordsService,
  KeywordUpsertConflictError,
  LeaguesService,
  LeagueUpsertConflictError,
  ManualImportBatchesService,
  MatchesService,
  MatchEventsService,
  MatchEventUpsertConflictError,
  MatchOutcomesService,
  MatchUpsertConflictError,
  MissingTrophyAwardsService,
  PlayerFillReductionsRecordService,
  PlayerFillService,
  PlayerLastingInjuryBackfillService,
  PlayerSkillsService,
  PlayersService,
  PlayerUpsertConflictError,
  PositionRulesSetKeywordsService,
  PositionRulesSetSkillCategoriesService,
  PositionRulesSetSkillsService,
  PositionRulesSetsService,
  PositionsService,
  PositionUpsertConflictError,
  RacesService,
  RaceUpsertConflictError,
  RulesSetsService,
  RulesSetUpsertConflictError,
  SkillRulesSetsService,
  SkillsService,
  SkillUpsertConflictError,
  SppAdjustmentsService,
  SppAwardValuesService,
  TeamsService,
  TeamUpsertConflictError,
  TrophiesService,
  TrophyAwardsService,
  TrophyUpsertConflictError,
} from '@blood-bowl-tracker/game-data';
import {
  TpCompetitionImportService,
  TpMatchImportService,
  TpOfficialTeamsImportService,
  TpRosterImportService,
} from '@blood-bowl-tracker/import-tp-live';
import { Injectable } from '@nestjs/common';
import type {
  AnySchema,
  ContractProcedure,
  ErrorMap,
  InferSchemaInput,
  Meta,
} from '@orpc/contract';
import { implement } from '@orpc/server';

import { PlayerSkillsSyncRouterService } from './player-skills-sync-router.service';
import {
  buildAdvancementCostsRoutes,
  buildCompetitionGroupsListRoute,
  buildExternalSystemsRoutes,
  buildManualImportBatchesRoutes,
  buildMatchResolveOutcomesRoute,
  buildPlayerFillRoute,
  buildPlayerLookupBatchRoute,
  buildPlayerSkillsRoutes,
  buildPlayerSppAdjustmentRoutes,
  buildPositionRulesSetKeywordsRoutes,
  buildPositionRulesSetSkillCategoriesRoutes,
  buildPositionRulesSetSkillsRoutes,
  buildPositionRulesSetsRoutes,
  buildPositionSyncRaceErasRoute,
  buildSkillRulesSetsRoutes,
  buildSppAwardValuesRoutes,
  buildTpCompetitionsRoutes,
  buildTpMatchesRoutes,
  buildTpOfficialTeamsRoutes,
  buildTpRostersRoutes,
  buildTrophyAwardsRoutes,
} from './rpc-router-factory-hand-written-routes';
import type {
  ResolvableService,
  ResolveBatchProcedure,
  ResolveBatchRouteOptions,
  ResolveProcedure,
  ResolveRouteOptions,
} from './rpc-router-factory-types';
import { UpsertHandlerService } from './upsert-handler.service';

/**
 * Assembles the oRPC router and supplies it through DI (the `RPC_ROUTER`
 * token) rather than composing it inside `RpcMiddleware`'s constructor. The
 * many-arg constructor is allowed: NestJS DI constructors are exempt from the
 * max-params rule.
 */
@Injectable()
export class RpcRouterFactoryService {
  constructor(
    private readonly bountiesService: BountiesService,
    private readonly coachesService: CoachesService,
    private readonly externalSystemsService: ExternalSystemsService,
    private readonly leaguesService: LeaguesService,
    private readonly racesService: RacesService,
    private readonly rulesSetsService: RulesSetsService,
    private readonly sppAwardValuesService: SppAwardValuesService,
    private readonly advancementCostsService: AdvancementCostsService,
    private readonly sppAdjustmentsService: SppAdjustmentsService,
    private readonly playerLastingInjuryBackfillService: PlayerLastingInjuryBackfillService,
    private readonly playerFillService: PlayerFillService,
    private readonly playerFillReductionsRecordService: PlayerFillReductionsRecordService,
    private readonly erasService: ErasService,
    private readonly positionsService: PositionsService,
    private readonly teamsService: TeamsService,
    private readonly competitionGroupsService: CompetitionGroupsService,
    private readonly competitionsService: CompetitionsService,
    private readonly matchesService: MatchesService,
    private readonly matchOutcomes: MatchOutcomesService,
    private readonly playersService: PlayersService,
    private readonly matchEventsService: MatchEventsService,
    private readonly positionRulesSetsService: PositionRulesSetsService,
    private readonly positionRulesSetSkillsService: PositionRulesSetSkillsService,
    private readonly positionRulesSetKeywordsService: PositionRulesSetKeywordsService,
    private readonly positionRulesSetSkillCategoriesService: PositionRulesSetSkillCategoriesService,
    private readonly playerSkillsService: PlayerSkillsService,
    private readonly playerSkillsSyncRouter: PlayerSkillsSyncRouterService,
    private readonly skillsService: SkillsService,
    private readonly keywordsService: KeywordsService,
    private readonly skillRulesSetsService: SkillRulesSetsService,
    private readonly trophiesService: TrophiesService,
    private readonly trophyAwardsService: TrophyAwardsService,
    private readonly missingTrophyAwards: MissingTrophyAwardsService,
    private readonly tpRosterImport: TpRosterImportService,
    private readonly tpMatchImport: TpMatchImportService,
    private readonly tpCompetitionImport: TpCompetitionImportService,
    private readonly tpOfficialTeamsImport: TpOfficialTeamsImportService,
    private readonly manualImportBatchesService: ManualImportBatchesService,
    private readonly upsertHandler: UpsertHandlerService,
  ) {}

  /**
   * One entity's upsert route, as a one-key object to spread into its block
   * in build(). unwrap pulls the entity and its created flag out of the
   * service's own differently-named result shape without any game-data
   * return shape changing.
   *
   * The remaining cast is unavoidable and safe: inside a generic body
   * TypeScript cannot resolve InferSchemaInput<TOutputSchema>, but every call
   * site instantiates it concretely, so the router type build() returns is
   * exactly what a hand-written implement(...).handler(...) would produce,
   * and oRPC still validates the handler's output against the contract's
   * schema at runtime.
   *
   * TErrorMap requires CONFLICT and BAD_REQUEST because the handler body
   * below unconditionally hands `errors` to UpsertHandlerService.run, which
   * calls `errors.CONFLICT(...)` on a conflict and `errors.BAD_REQUEST(...)`
   * on the other known domain failures -- without the constraint, a
   * procedure built by `upsertProcedureBadRequestOnly()` (no CONFLICT) would
   * still type-check here and only fail at runtime, the first time a real
   * conflict occurred. Once the constraint is in place, `errors` already
   * satisfies ConflictErrors structurally, so no cast is needed to pass it to
   * UpsertHandlerService.run. This is deliberately narrower than
   * buildUpsertBatchRoute's TErrorMap: runBatch never touches `errors` (a
   * per-item domain failure becomes that item's `{success: false}` entry,
   * not a thrown contract error), so an upsertBatch procedure legitimately
   * declares no CONFLICT/BAD_REQUEST at all -- see
   * `batchUpsertProcedure` in packages/api-contract.
   */
  private buildUpsertRoute<
    TInputSchema extends AnySchema,
    TOutputSchema extends AnySchema,
    TErrorMap extends ErrorMap & { CONFLICT: unknown; BAD_REQUEST: unknown },
    TMeta extends Meta,
    TInput,
    TResult,
    TEntity extends object,
  >(options: {
    procedure: ContractProcedure<TInputSchema, TOutputSchema, TErrorMap, TMeta>;
    service: { upsert(input: TInput): Promise<TResult> };
    conflictError: abstract new (...args: never[]) => Error;
    unwrap: (result: TResult) => { entity: TEntity; created: boolean };
  }) {
    return {
      upsert: implement(options.procedure).handler(
        async ({ input, errors }) => {
          const result = await this.upsertHandler.run(
            errors,
            options.conflictError,
            async () => options.unwrap(await options.service.upsert(input)),
          );
          return result as unknown as InferSchemaInput<TOutputSchema>;
        },
      ),
    };
  }

  /**
   * The batch counterpart of buildUpsertRoute. A per-item domain failure
   * becomes that item's failure entry rather than a thrown contract error --
   * see UpsertHandlerService.runBatch. The casts are the same
   * deferred-generic ones buildUpsertRoute explains.
   *
   * TErrorMap here is left as plain ErrorMap, unlike buildUpsertRoute's
   * CONFLICT/BAD_REQUEST-carrying constraint: the handler below never reads
   * `errors` -- runBatch reports a domain failure as that item's
   * `{success: false}` entry, so a procedure's error map isn't consulted at
   * all. Tightening this constraint to match buildUpsertRoute would
   * incorrectly reject the real upsertBatch procedures, which are built by
   * `batchUpsertProcedure()` and deliberately declare no errors.
   */
  private buildUpsertBatchRoute<
    TInputSchema extends AnySchema,
    TOutputSchema extends AnySchema,
    TErrorMap extends ErrorMap,
    TMeta extends Meta,
    TInput,
    TResult,
    TEntity extends object,
  >(options: {
    procedure: ContractProcedure<TInputSchema, TOutputSchema, TErrorMap, TMeta>;
    service: { upsert(input: TInput): Promise<TResult> };
    conflictError: abstract new (...args: never[]) => Error;
    unwrap: (result: TResult) => { entity: TEntity; created: boolean };
  }) {
    return {
      upsertBatch: implement(options.procedure).handler(async ({ input }) => {
        const items = input as unknown as TInput[];
        const results = await this.upsertHandler.runBatch(
          options.conflictError,
          items.map(
            (item) => async () =>
              options.unwrap(await options.service.upsert(item)),
          ),
        );
        return results as unknown as InferSchemaInput<TOutputSchema>;
      }),
    };
  }

  // One entity's resolve route, as a one-key object to spread into its block
  // in build(). No domain error to translate — a miss is a normal result.
  private buildResolveRoute(options: ResolveRouteOptions) {
    return {
      resolve: implement(options.procedure).handler(({ input }) =>
        options.service.resolve(input),
      ),
    };
  }

  // The batch counterpart of buildResolveRoute.
  private buildResolveBatchRoute(options: ResolveBatchRouteOptions) {
    return {
      resolveBatch: implement(options.procedure).handler(({ input }) =>
        options.service.resolveBatch(input),
      ),
    };
  }

  /**
   * All four routes for an entity whose contract and game-data service are an
   * exact match of the standard shape — nothing more, nothing less. An entity
   * that is a strict subset or superset (players, positions,
   * competitionGroups, matches, matchEvents, trophies) composes the individual
   * builders instead and hand-writes what is left, so the extra or missing
   * procedure stays visible at its own block.
   *
   * The resolve procedures are one concrete type across every entity, so only
   * the two upsert procedures need their schema generics carried through.
   *
   * This builder (and buildUpsertRoute/buildUpsertBatchRoute underneath it)
   * erases the compile-time link between one entity's procedure, its
   * game-data service, and its conflict-error class -- each is just a
   * concretely-typed value passed to a generic body. TErrorMap's
   * CONFLICT/BAD_REQUEST constraint (see buildUpsertRoute) catches a
   * procedure/handler-shape mismatch, but nothing here checks that
   * `conflictError` is actually *this* entity's conflict class, or that
   * `unwrap` reads the right key off `service.upsert`'s result. That
   * per-entity triple is verified only by each entity's own spec file
   * exercising build()'s output end to end -- see the note on
   * rpc-router-factory-builders.service.spec.ts.
   */
  private buildStandardEntityRoutes<
    TUpsertIn extends AnySchema,
    TUpsertOut extends AnySchema,
    TUpsertErr extends ErrorMap & { CONFLICT: unknown; BAD_REQUEST: unknown },
    TUpsertMeta extends Meta,
    TBatchIn extends AnySchema,
    TBatchOut extends AnySchema,
    TBatchErr extends ErrorMap,
    TBatchMeta extends Meta,
    TInput,
    TResult,
    TEntity extends object,
  >(options: {
    procedures: {
      upsert: ContractProcedure<TUpsertIn, TUpsertOut, TUpsertErr, TUpsertMeta>;
      upsertBatch: ContractProcedure<
        TBatchIn,
        TBatchOut,
        TBatchErr,
        TBatchMeta
      >;
      resolve: ResolveProcedure;
      resolveBatch: ResolveBatchProcedure;
    };
    service: { upsert(input: TInput): Promise<TResult> } & ResolvableService;
    conflictError: abstract new (...args: never[]) => Error;
    unwrap: (result: TResult) => { entity: TEntity; created: boolean };
  }) {
    return {
      ...this.buildUpsertRoute({
        procedure: options.procedures.upsert,
        service: options.service,
        conflictError: options.conflictError,
        unwrap: options.unwrap,
      }),
      ...this.buildUpsertBatchRoute({
        procedure: options.procedures.upsertBatch,
        service: options.service,
        conflictError: options.conflictError,
        unwrap: options.unwrap,
      }),
      ...this.buildResolveRoute({
        procedure: options.procedures.resolve,
        service: options.service,
      }),
      ...this.buildResolveBatchRoute({
        procedure: options.procedures.resolveBatch,
        service: options.service,
      }),
    };
  }

  build() {
    return {
      bounties: this.buildStandardEntityRoutes({
        procedures: contract.bounties,
        service: this.bountiesService,
        conflictError: BountyUpsertConflictError,
        unwrap: (r) => ({ entity: r.bounty, created: r.created }),
      }),
      coaches: this.buildStandardEntityRoutes({
        procedures: contract.coaches,
        service: this.coachesService,
        conflictError: CoachUpsertConflictError,
        unwrap: (r) => ({ entity: r.coach, created: r.created }),
      }),
      leagues: this.buildStandardEntityRoutes({
        procedures: contract.leagues,
        service: this.leaguesService,
        conflictError: LeagueUpsertConflictError,
        unwrap: (r) => ({ entity: r.league, created: r.created }),
      }),
      races: this.buildStandardEntityRoutes({
        procedures: contract.races,
        service: this.racesService,
        conflictError: RaceUpsertConflictError,
        unwrap: (r) => ({ entity: r.race, created: r.created }),
      }),
      players: {
        ...this.buildUpsertRoute({
          procedure: contract.players.upsert,
          service: this.playersService,
          conflictError: PlayerUpsertConflictError,
          unwrap: (r) => ({ entity: r.player, created: r.created }),
        }),
        ...this.buildUpsertBatchRoute({
          procedure: contract.players.upsertBatch,
          service: this.playersService,
          conflictError: PlayerUpsertConflictError,
          unwrap: (r) => ({ entity: r.player, created: r.created }),
        }),
        ...buildPlayerSppAdjustmentRoutes(
          this.sppAdjustmentsService,
          this.playerLastingInjuryBackfillService,
        ),
        ...buildPlayerFillRoute(
          this.upsertHandler,
          this.playerFillService,
          this.playerFillReductionsRecordService,
        ),
        ...this.buildResolveRoute({
          procedure: contract.players.resolve,
          service: this.playersService,
        }),
        ...this.buildResolveBatchRoute({
          procedure: contract.players.resolveBatch,
          service: this.playersService,
        }),
        ...buildPlayerLookupBatchRoute(this.playersService),
      },
      positions: {
        ...this.buildUpsertRoute({
          procedure: contract.positions.upsert,
          service: this.positionsService,
          conflictError: PositionUpsertConflictError,
          unwrap: (r) => ({ entity: r.position, created: r.created }),
        }),
        ...this.buildUpsertBatchRoute({
          procedure: contract.positions.upsertBatch,
          service: this.positionsService,
          conflictError: PositionUpsertConflictError,
          unwrap: (r) => ({ entity: r.position, created: r.created }),
        }),
        ...buildPositionSyncRaceErasRoute(
          this.upsertHandler,
          this.positionsService,
        ),
        ...this.buildResolveRoute({
          procedure: contract.positions.resolve,
          service: this.positionsService,
        }),
        ...this.buildResolveBatchRoute({
          procedure: contract.positions.resolveBatch,
          service: this.positionsService,
        }),
      },
      positionRulesSets: buildPositionRulesSetsRoutes(
        this.upsertHandler,
        this.positionRulesSetsService,
      ),
      positionRulesSetSkills: buildPositionRulesSetSkillsRoutes(
        this.upsertHandler,
        this.positionRulesSetSkillsService,
      ),
      playerSkills: buildPlayerSkillsRoutes(
        this.upsertHandler,
        this.playerSkillsService,
        this.playerSkillsSyncRouter,
      ),
      skills: this.buildStandardEntityRoutes({
        procedures: contract.skills,
        service: this.skillsService,
        conflictError: SkillUpsertConflictError,
        unwrap: (r) => ({ entity: r.skill, created: r.created }),
      }),
      keywords: this.buildStandardEntityRoutes({
        procedures: contract.keywords,
        service: this.keywordsService,
        conflictError: KeywordUpsertConflictError,
        unwrap: (r) => ({ entity: r.keyword, created: r.created }),
      }),
      positionRulesSetKeywords: buildPositionRulesSetKeywordsRoutes(
        this.upsertHandler,
        this.positionRulesSetKeywordsService,
      ),
      positionRulesSetSkillCategories:
        buildPositionRulesSetSkillCategoriesRoutes(
          this.upsertHandler,
          this.positionRulesSetSkillCategoriesService,
        ),
      skillRulesSets: buildSkillRulesSetsRoutes(
        this.upsertHandler,
        this.skillRulesSetsService,
      ),
      rulesSets: this.buildStandardEntityRoutes({
        procedures: contract.rulesSets,
        service: this.rulesSetsService,
        conflictError: RulesSetUpsertConflictError,
        unwrap: (r) => ({ entity: r.rulesSet, created: r.created }),
      }),
      sppAwardValues: buildSppAwardValuesRoutes(
        this.upsertHandler,
        this.sppAwardValuesService,
      ),
      advancementCosts: buildAdvancementCostsRoutes(
        this.upsertHandler,
        this.advancementCostsService,
      ),
      eras: this.buildStandardEntityRoutes({
        procedures: contract.eras,
        service: this.erasService,
        conflictError: EraUpsertConflictError,
        unwrap: (r) => ({ entity: r.era, created: r.created }),
      }),
      competitionGroups: {
        ...this.buildUpsertRoute({
          procedure: contract.competitionGroups.upsert,
          service: this.competitionGroupsService,
          conflictError: CompetitionGroupUpsertConflictError,
          unwrap: (r) => ({ entity: r.competitionGroup, created: r.created }),
        }),
        ...this.buildResolveRoute({
          procedure: contract.competitionGroups.resolve,
          service: this.competitionGroupsService,
        }),
        ...this.buildResolveBatchRoute({
          procedure: contract.competitionGroups.resolveBatch,
          service: this.competitionGroupsService,
        }),
        ...buildCompetitionGroupsListRoute(this.competitionGroupsService),
      },
      competitions: this.buildStandardEntityRoutes({
        procedures: contract.competitions,
        service: this.competitionsService,
        conflictError: CompetitionUpsertConflictError,
        unwrap: (r) => ({ entity: r.competition, created: r.created }),
      }),
      matches: {
        ...this.buildUpsertRoute({
          procedure: contract.matches.upsert,
          service: this.matchesService,
          conflictError: MatchUpsertConflictError,
          unwrap: (r) => ({ entity: r.match, created: r.created }),
        }),
        ...this.buildUpsertBatchRoute({
          procedure: contract.matches.upsertBatch,
          service: this.matchesService,
          conflictError: MatchUpsertConflictError,
          unwrap: (r) => ({ entity: r.match, created: r.created }),
        }),
        ...buildMatchResolveOutcomesRoute(this.matchOutcomes),
      },
      matchEvents: {
        ...this.buildUpsertRoute({
          procedure: contract.matchEvents.upsert,
          service: this.matchEventsService,
          conflictError: MatchEventUpsertConflictError,
          unwrap: (r) => ({ entity: r.matchEvent, created: r.created }),
        }),
        ...this.buildUpsertBatchRoute({
          procedure: contract.matchEvents.upsertBatch,
          service: this.matchEventsService,
          conflictError: MatchEventUpsertConflictError,
          unwrap: (r) => ({ entity: r.matchEvent, created: r.created }),
        }),
      },
      teams: this.buildStandardEntityRoutes({
        procedures: contract.teams,
        service: this.teamsService,
        conflictError: TeamUpsertConflictError,
        unwrap: (r) => ({ entity: r.team, created: r.created }),
      }),
      trophies: {
        // Only `upsert`: the contract defines no `upsertBatch` for trophies
        // (29 curated rows, imported one at a time by tools/import-manual).
        ...this.buildUpsertRoute({
          procedure: contract.trophies.upsert,
          service: this.trophiesService,
          conflictError: TrophyUpsertConflictError,
          unwrap: (r) => ({ entity: r.trophy, created: r.created }),
        }),
        // By name rather than external id, so it uses no resolve builder --
        // see the contract's own note on why trophies are the exception.
        resolveByName: implement(contract.trophies.resolveByName).handler(
          ({ input }) => this.trophiesService.resolveByName(input.name),
        ),
      },
      trophyAwards: buildTrophyAwardsRoutes({
        upsertHandler: this.upsertHandler,
        trophyAwardsService: this.trophyAwardsService,
        missingTrophyAwards: this.missingTrophyAwards,
      }),
      externalSystems: buildExternalSystemsRoutes(
        this.upsertHandler,
        this.externalSystemsService,
      ),
      manualImportBatches: buildManualImportBatchesRoutes(
        this.upsertHandler,
        this.manualImportBatchesService,
      ),
      tpRosters: buildTpRostersRoutes(this.tpRosterImport),
      tpMatches: buildTpMatchesRoutes(this.tpMatchImport),
      tpCompetitions: buildTpCompetitionsRoutes(this.tpCompetitionImport),
      tpOfficialTeams: buildTpOfficialTeamsRoutes(this.tpOfficialTeamsImport),
    };
  }
}
