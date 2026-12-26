import { contract } from '@blood-bowl-tracker/api-contract';
import {
  CompetitionGroupsService,
  MatchOutcomesService,
} from '@blood-bowl-tracker/game-data';
import { Injectable } from '@nestjs/common';
import { implement } from '@orpc/server';

import type { ImplementedContractRouter } from './contract-router.types';

/**
 * Hand-written match and competition-group procedures that sit beside the
 * standard routes of their entities. RpcRouterFactoryService.build() spreads
 * each block into its entity. The comment on each method records why its
 * procedure is hand-written.
 */
@Injectable()
export class MatchRoutesService {
  constructor(
    private readonly matchOutcomes: MatchOutcomesService,
    private readonly competitionGroupsService: CompetitionGroupsService,
  ) {}

  // matches.resolveOutcomes: not routed through the upsert handler — this
  // procedure has no CONFLICT/BAD_REQUEST error to map. A match whose outcome
  // cannot be determined comes back in `unresolvedMatchIds` for the caller to
  // report, rather than as a thrown error.
  matchResolveOutcomes(): Pick<
    ImplementedContractRouter<typeof contract.matches>,
    'resolveOutcomes'
  > {
    return {
      resolveOutcomes: implement(contract.matches.resolveOutcomes).handler(
        ({ input }) => this.matchOutcomes.resolveForCompetition(input),
      ),
    };
  }

  // competitionGroups.list: not one of the standard upsert/resolve shapes at
  // all — it lists every group. The service's `listAllForApi` projects the
  // contract's CompetitionGroupSchema fields in the query, so the
  // history-tracking columns the contract does not carry are never read here.
  competitionGroupsList(): Pick<
    ImplementedContractRouter<typeof contract.competitionGroups>,
    'list'
  > {
    return {
      list: implement(contract.competitionGroups.list).handler(() =>
        this.competitionGroupsService.listAllForApi(),
      ),
    };
  }
}
