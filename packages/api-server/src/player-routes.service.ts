import { contract } from '@blood-bowl-tracker/api-contract';
import {
  PlayerFillReductionsRecordService,
  PlayerFillService,
  PlayerLastingInjuryBackfillService,
  PlayerSkillsService,
  PlayersService,
  SppAdjustmentsService,
} from '@blood-bowl-tracker/game-data';
import { Injectable } from '@nestjs/common';
import { implement } from '@orpc/server';

import type { ImplementedContractRouter } from './contract-router.types';
import { PlayerSkillsSyncRouterService } from './player-skills-sync-router.service';
import { UpsertHandlerService } from './upsert-handler.service';

/**
 * The hand-written player procedures: the ones beside the standard
 * upsert/resolve routes on `players`, and the `playerSkills` block.
 * RpcRouterFactoryService.build() spreads or places each block. The comment
 * on each method records why its procedures are hand-written.
 */
@Injectable()
export class PlayerRoutesService {
  constructor(
    private readonly upsertHandler: UpsertHandlerService,
    private readonly sppAdjustmentsService: SppAdjustmentsService,
    private readonly lastingInjuryBackfillService: PlayerLastingInjuryBackfillService,
    private readonly playerFillService: PlayerFillService,
    private readonly reductionsRecord: PlayerFillReductionsRecordService,
    private readonly playersService: PlayersService,
    private readonly playerSkillsService: PlayerSkillsService,
    private readonly playerSkillsSyncRouter: PlayerSkillsSyncRouterService,
  ) {}

  // players.syncScrapedSppAdjustments / syncReportedSppAdjustments /
  // syncLastingInjuryHistory: not routed through the upsert handler — there is
  // no external-id conflict to map and no entity+created shape to return.
  //
  // syncLastingInjuryHistory is the post-matchEvents backfill: it manufactures
  // the players_history versions a freshly-inserted player needs for a lasting
  // injury healed before the run, reading match_events the importer has already
  // written. It delegates straight through, like the two SPP adjustment syncs.
  playerSppAdjustment(): Pick<
    ImplementedContractRouter<typeof contract.players>,
    | 'syncScrapedSppAdjustments'
    | 'syncReportedSppAdjustments'
    | 'syncLastingInjuryHistory'
  > {
    return {
      syncScrapedSppAdjustments: implement(
        contract.players.syncScrapedSppAdjustments,
      ).handler(({ input }) =>
        this.sppAdjustmentsService.syncScrapedAdjustments(input),
      ),
      syncReportedSppAdjustments: implement(
        contract.players.syncReportedSppAdjustments,
      ).handler(({ input }) =>
        this.sppAdjustmentsService.syncReportedAdjustments(input),
      ),
      syncLastingInjuryHistory: implement(
        contract.players.syncLastingInjuryHistory,
      ).handler(({ input }) =>
        this.lastingInjuryBackfillService.syncLastingInjuryHistory(input),
      ),
    };
  }

  // players.fillIncomplete: one manual fill of a missing TP player's data, not
  // an upsert -- no external-id conflict to map and no entity+created shape to
  // return. players.recordLastingReductions: the lasting stat reductions of
  // one complete TP player, derived from his stored data. Both go through
  // `runSync`, which maps the services' refusals (`IncompletePlayerFillError`,
  // and `CharacteristicFormatMismatchError` for characteristics no rules set
  // of the player's era allows) to BAD_REQUEST.
  playerFill(): Pick<
    ImplementedContractRouter<typeof contract.players>,
    'fillIncomplete' | 'recordLastingReductions'
  > {
    return {
      fillIncomplete: implement(contract.players.fillIncomplete).handler(
        ({ input, errors }) =>
          this.upsertHandler.runSync(errors, () =>
            this.playerFillService.fill(input),
          ),
      ),
      recordLastingReductions: implement(
        contract.players.recordLastingReductions,
      ).handler(({ input, errors }) =>
        this.upsertHandler.runSync(errors, () =>
          this.reductionsRecord.record(input),
        ),
      ),
    };
  }

  // players.lookupBatch: a read-only lookup with no generic builder of its own.
  // It is resolveBatch's shape with team era and era added to a found answer,
  // so it delegates straight through with nothing to translate: a miss is a
  // normal answer, not an error.
  playerLookupBatch(): Pick<
    ImplementedContractRouter<typeof contract.players>,
    'lookupBatch'
  > {
    return {
      lookupBatch: implement(contract.players.lookupBatch).handler(
        ({ input }) => this.playersService.lookupBatch(input),
      ),
    };
  }

  // playerSkills: same shape and same reasoning as positionRulesSetSkills in
  // RulesSetRoutesService (rules-set-routes.service.ts). `runSync` maps the
  // service's authored-data rejections — a player or skill that does not
  // exist, and a batch repeating one natural key — to BAD_REQUEST.
  // PlayerSkillsSyncRouterService picks the service that writes the batch; the
  // curated order check's refusal (`CuratedAdvancementOrderError`) is mapped to
  // BAD_REQUEST by `runSync` too.
  //
  // `list` delegates to `listByPlayer`, whose rows also carry the skill's name
  // and its category and elite flag under the requested rules set; the
  // contract's output schema strips those and keeps the stored free-extra flag.
  playerSkills(): ImplementedContractRouter<typeof contract.playerSkills> {
    return {
      sync: implement(contract.playerSkills.sync).handler(({ input, errors }) =>
        this.upsertHandler.runSync(errors, () =>
          this.playerSkillsSyncRouter.sync(input),
        ),
      ),
      list: implement(contract.playerSkills.list).handler(({ input }) =>
        this.playerSkillsService.listByPlayer(input.playerId, input.rulesSetId),
      ),
    };
  }
}
