import { contract } from '@blood-bowl-tracker/api-contract';
import {
  CompetitionGroupsService,
  MatchOutcomesService,
  PositionRulesSetKeywordsService,
  PositionRulesSetSkillCategoriesService,
  PositionRulesSetSkillsService,
  PositionRulesSetsService,
  PositionsService,
  SkillRulesSetsService,
} from '@blood-bowl-tracker/game-data';
import {
  TpCompetitionImportService,
  TpMatchImportService,
  TpOfficialTeamsImportService,
  TpRosterImportService,
} from '@blood-bowl-tracker/import-tp-live';
import { implement } from '@orpc/server';

import type { UpsertHandlerService } from './upsert-handler.service';

/**
 * Route-building for procedures that are fully hand-written forever — they
 * never use any of RpcRouterFactoryService's generic route builders, either
 * because the whole entity is non-standard (sppAwardValues, advancementCosts,
 * trophyAwards, externalSystems) or because the procedure is a one-off extra alongside an
 * otherwise-standard entity (e.g. positions.syncRaceEras). These live here —
 * rather than the generic builder methods, which stay in
 * rpc-router-factory.service.ts — purely to keep that file under its
 * 500-line ESLint cap; each comment below records why its own procedure is
 * hand-written. This fits CLAUDE.md's "Service vs. loose function"
 * exemption 2 — pure assembly wrapped by a factory service — the same
 * pattern as `buildFactTree`/`FactTreeFactoryService`:
 * each function here is pure declarative assembly of a route object, invoked
 * only from `RpcRouterFactoryService.build()`, itself a thin `@Injectable()`
 * factory that supplies the real, already-injected dependencies once.
 */

// positionRulesSets: not routed through the upsert handler's `run`/
// `runWithoutConflict`, for the same reason sppAwardValues.sync is not — a row
// is keyed by (positionId, rulesSetId) rather than external ids, so there is no
// CONFLICT to map and no entity+created shape to return. It does still go
// through the handler's `runSync`, which owns the two classifications this
// procedure needs: a characteristic format mismatch and a pair named twice in
// one batch are authored-data feedback the importer reports per entry, so
// BAD_REQUEST rather than an internal error.
export function buildPositionRulesSetsRoutes(
  upsertHandler: UpsertHandlerService,
  positionRulesSetsService: PositionRulesSetsService,
) {
  return {
    sync: implement(contract.positionRulesSets.sync).handler(
      ({ input, errors }) =>
        upsertHandler.runSync(errors, () =>
          positionRulesSetsService.sync(input),
        ),
    ),
  };
}

// positions.syncRaceEras: not routed through the upsert handler's `run`/
// `runWithoutConflict` — it syncs a race/era join, not an upsert with a
// conflict class. It does go through `runSync`, which maps the service's
// authored-data rejections — a position that does not exist, and a race/era
// pair with no race_eras row — to BAD_REQUEST.
export function buildPositionSyncRaceErasRoute(
  upsertHandler: UpsertHandlerService,
  positionsService: PositionsService,
) {
  return {
    syncRaceEras: implement(contract.positions.syncRaceEras).handler(
      ({ input, errors }) =>
        upsertHandler.runSync(errors, () =>
          positionsService.syncRaceEras(input),
        ),
    ),
  };
}

// matches.resolveOutcomes: not routed through the upsert handler — this
// procedure has no CONFLICT/BAD_REQUEST error to map. A match whose outcome
// cannot be determined comes back in `unresolvedMatchIds` for the caller to
// report, rather than as a thrown error.
export function buildMatchResolveOutcomesRoute(
  matchOutcomes: MatchOutcomesService,
) {
  return {
    resolveOutcomes: implement(contract.matches.resolveOutcomes).handler(
      ({ input }) => matchOutcomes.resolveForCompetition(input),
    ),
  };
}

// competitionGroups.list: not one of the standard upsert/resolve shapes at
// all — it lists every group. The service's `listAllForApi` projects the
// contract's CompetitionGroupSchema fields in the query, so the
// history-tracking columns the contract does not carry are never read here.
export function buildCompetitionGroupsListRoute(
  competitionGroupsService: CompetitionGroupsService,
) {
  return {
    list: implement(contract.competitionGroups.list).handler(() =>
      competitionGroupsService.listAllForApi(),
    ),
  };
}

// skillRulesSets: not routed through the upsert handler's `run`/
// `runWithoutConflict`, for the same reason positionRulesSets.sync is not — a
// row is keyed by (skillId, rulesSetId) rather than external ids, so there is
// no CONFLICT to map and no entity+created shape to return. It does go
// through `runSync`, which maps the service's authored-data rejections — a
// pair named twice in one batch, and a skill or rules set that does not
// exist — to BAD_REQUEST.
//
// `list` is plainly read-only and declares no errors. It delegates to
// `listBySkill`, whose rows also carry the rules set's name; the contract's
// output schema does not, so that never reaches the caller.
export function buildSkillRulesSetsRoutes(
  upsertHandler: UpsertHandlerService,
  skillRulesSetsService: SkillRulesSetsService,
) {
  return {
    sync: implement(contract.skillRulesSets.sync).handler(({ input, errors }) =>
      upsertHandler.runSync(errors, () => skillRulesSetsService.sync(input)),
    ),
    list: implement(contract.skillRulesSets.list).handler(({ input }) =>
      skillRulesSetsService.listBySkill(input.skillId),
    ),
  };
}

// positionRulesSetSkills: same shape and same reasoning as skillRulesSets
// above. `runSync` maps the service's authored-data rejections — a skill the
// rules set does not have, and a position/rules-set pair with no
// characteristics recorded yet — to BAD_REQUEST.
//
// `list` delegates to `listByPosition`, whose rows also carry the rules set's
// and the skill's names; the contract's output schema carries neither.
export function buildPositionRulesSetSkillsRoutes(
  upsertHandler: UpsertHandlerService,
  positionRulesSetSkillsService: PositionRulesSetSkillsService,
) {
  return {
    sync: implement(contract.positionRulesSetSkills.sync).handler(
      ({ input, errors }) =>
        upsertHandler.runSync(errors, () =>
          positionRulesSetSkillsService.sync(input),
        ),
    ),
    list: implement(contract.positionRulesSetSkills.list).handler(({ input }) =>
      positionRulesSetSkillsService.listByPosition(input.positionId),
    ),
  };
}

// positionRulesSetKeywords: same shape and same reasoning as
// positionRulesSetSkills above. `runSync` maps the service's authored-data
// rejections -- a position/rules-set pair with no characteristics row, and a
// batch repeating one natural key -- to BAD_REQUEST. `list` delegates to
// `listByPosition`, whose rows also carry the rules set's and the keyword's
// names; the contract's output schema carries the keyword's name but not the
// rules set's.
export function buildPositionRulesSetKeywordsRoutes(
  upsertHandler: UpsertHandlerService,
  positionRulesSetKeywordsService: PositionRulesSetKeywordsService,
) {
  return {
    sync: implement(contract.positionRulesSetKeywords.sync).handler(
      ({ input, errors }) =>
        upsertHandler.runSync(errors, () =>
          positionRulesSetKeywordsService.sync(input),
        ),
    ),
    list: implement(contract.positionRulesSetKeywords.list).handler(
      ({ input }) =>
        positionRulesSetKeywordsService.listByPosition(input.positionId),
    ),
  };
}

// positionRulesSetSkillCategories: same shape as positionRulesSetKeywords
// above, but sync only. `runSync` maps the service's authored-data
// rejections to BAD_REQUEST: a pair with no characteristics row, a trait or
// unique category, a category listed twice, or a pair repeated in the batch.
export function buildPositionRulesSetSkillCategoriesRoutes(
  upsertHandler: UpsertHandlerService,
  positionRulesSetSkillCategoriesService: PositionRulesSetSkillCategoriesService,
) {
  return {
    sync: implement(contract.positionRulesSetSkillCategories.sync).handler(
      ({ input, errors }) =>
        upsertHandler.runSync(errors, () =>
          positionRulesSetSkillCategoriesService.sync(input),
        ),
    ),
  };
}

// tpRosters.import: a coarse TP import, not an upsert of one entity. Every
// failure is reported in the result's ImportResults, so it declares no
// contract error and is not routed through the upsert handler.
export function buildTpRostersRoutes(tpRosterImport: TpRosterImportService) {
  return {
    import: implement(contract.tpRosters.import).handler(({ input }) =>
      tpRosterImport.importRawRoster({
        content: input.roster,
        era: input.era,
        matchEmbeddedPlayers: input.matchEmbeddedPlayers,
        deferSppTotal: input.deferSppTotal,
        legacyTpId: input.legacyTpId,
        aliasTpIds: input.aliasTpIds,
        eraAliasTpIds: input.eraAliasTpIds,
      }),
    ),
  };
}

// tpMatches.import: a coarse TP import, like tpRosters.import. Every failure
// is reported in the result's ImportResults, so it declares no contract
// error and is not routed through the upsert handler.
export function buildTpMatchesRoutes(tpMatchImport: TpMatchImportService) {
  return {
    import: implement(contract.tpMatches.import).handler(({ input }) =>
      tpMatchImport.importRawMatch({
        content: input.match,
        bracket: input.bracket,
        competitionTpId: input.competitionTpId,
      }),
    ),
  };
}

// tpCompetitions.import: a coarse TP import, like tpRosters.import. Every
// failure is reported in the result's ImportResults, so it declares no
// contract error and is not routed through the upsert handler. Only the
// contract's stages are returned: the core's competitionCreated flag and
// competitionId are for the live import alone.
export function buildTpCompetitionsRoutes(
  tpCompetitionImport: TpCompetitionImportService,
) {
  return {
    import: implement(contract.tpCompetitions.import).handler(
      async ({ input }) => {
        const { competition, participation, trophyAwards } =
          await tpCompetitionImport.importCompetition(input);
        return { competition, participation, trophyAwards };
      },
    ),
  };
}

// tpOfficialTeams.import: a coarse TP import, like tpRosters.import. Every
// failure is reported in the result's per-stage ImportResults, so it
// declares no contract error and is not routed through the upsert handler.
export function buildTpOfficialTeamsRoutes(
  tpOfficialTeamsImport: TpOfficialTeamsImportService,
) {
  return {
    import: implement(contract.tpOfficialTeams.import).handler(({ input }) =>
      tpOfficialTeamsImport.importOfficialTeams(input),
    ),
  };
}
