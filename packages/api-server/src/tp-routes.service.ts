import { contract } from '@blood-bowl-tracker/api-contract';
import {
  TpCompetitionImportService,
  TpMatchImportService,
  TpOfficialTeamsImportService,
  TpRosterImportService,
} from '@blood-bowl-tracker/import-tp-server';
import { Injectable } from '@nestjs/common';
import { implement } from '@orpc/server';

import type { ImplementedContractRouter } from './contract-router.types';

/**
 * The coarse TP import procedures, one per TP source kind. Each reports
 * every failure in its result's ImportResults, so none declares a contract
 * error or goes through UpsertHandlerService. RpcRouterFactoryService.build()
 * places each block under its contract key.
 */
@Injectable()
export class TpRoutesService {
  constructor(
    private readonly tpRosterImport: TpRosterImportService,
    private readonly tpMatchImport: TpMatchImportService,
    private readonly tpCompetitionImport: TpCompetitionImportService,
    private readonly tpOfficialTeamsImport: TpOfficialTeamsImportService,
  ) {}

  // tpRosters.import: a coarse TP import, not an upsert of one entity. Every
  // failure is reported in the result's ImportResults, so it declares no
  // contract error and is not routed through the upsert handler.
  tpRosters(): ImplementedContractRouter<typeof contract.tpRosters> {
    return {
      import: implement(contract.tpRosters.import).handler(({ input }) =>
        this.tpRosterImport.importRawRoster({
          content: input.roster,
          era: input.era,
          matchEmbeddedPlayers: input.matchEmbeddedPlayers,
          ...(input.deferSppTotal !== undefined && {
            deferSppTotal: input.deferSppTotal,
          }),
          ...(input.legacyTpId !== undefined && {
            legacyTpId: input.legacyTpId,
          }),
          ...(input.aliasTpIds !== undefined && {
            aliasTpIds: input.aliasTpIds,
          }),
          ...(input.eraAliasTpIds !== undefined && {
            eraAliasTpIds: input.eraAliasTpIds,
          }),
        }),
      ),
    };
  }

  // tpMatches.import: a coarse TP import, like tpRosters.import. Every failure
  // is reported in the result's ImportResults, so it declares no contract
  // error and is not routed through the upsert handler.
  tpMatches(): ImplementedContractRouter<typeof contract.tpMatches> {
    return {
      import: implement(contract.tpMatches.import).handler(({ input }) =>
        this.tpMatchImport.importRawMatch({
          content: input.match,
          bracket: input.bracket,
          playoffPlaces: input.playoffPlaces,
          stagesUncertain: input.stagesUncertain,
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
  tpCompetitions(): ImplementedContractRouter<typeof contract.tpCompetitions> {
    return {
      import: implement(contract.tpCompetitions.import).handler(
        async ({ input }) => {
          const { competition, participation, trophyAwards } =
            await this.tpCompetitionImport.importCompetition(input);
          return { competition, participation, trophyAwards };
        },
      ),
    };
  }

  // tpOfficialTeams.import: a coarse TP import, like tpRosters.import. Every
  // failure is reported in the result's per-stage ImportResults, so it
  // declares no contract error and is not routed through the upsert handler.
  tpOfficialTeams(): ImplementedContractRouter<
    typeof contract.tpOfficialTeams
  > {
    return {
      import: implement(contract.tpOfficialTeams.import).handler(({ input }) =>
        this.tpOfficialTeamsImport.importOfficialTeams(input),
      ),
    };
  }
}
