import { contract } from '@blood-bowl-tracker/api-contract';
import {
  CompetitionGroupsService,
  MatchOutcomesService,
} from '@blood-bowl-tracker/game-data';
import {
  TpCompetitionImportService,
  TpMatchImportService,
  TpOfficialTeamsImportService,
  TpRosterImportService,
} from '@blood-bowl-tracker/import-tp-live';
import { implement } from '@orpc/server';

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
