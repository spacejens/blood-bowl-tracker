import { contract } from '@blood-bowl-tracker/api-contract';
import {
  PositionRulesSetKeywordsService,
  PositionRulesSetSkillCategoriesService,
  PositionRulesSetSkillsService,
  PositionRulesSetsService,
  PositionsService,
  SkillRulesSetsService,
} from '@blood-bowl-tracker/game-data';
import { Injectable } from '@nestjs/common';
import { implement } from '@orpc/server';

import type { ImplementedContractRouter } from './contract-router.types';
import { UpsertHandlerService } from './upsert-handler.service';

/**
 * The hand-written rules-set procedures: syncs keyed by a (position or
 * skill, rules set) pair rather than external ids, so there is no CONFLICT
 * to map and no entity+created shape to return, plus `positions.syncRaceEras`.
 * RpcRouterFactoryService.build() places or spreads each block. The comment
 * on each method records why its procedures are hand-written.
 */
@Injectable()
export class RulesSetRoutesService {
  constructor(
    private readonly upsertHandler: UpsertHandlerService,
    private readonly positionRulesSetsService: PositionRulesSetsService,
    private readonly positionsService: PositionsService,
    private readonly skillRulesSetsService: SkillRulesSetsService,
    private readonly positionRulesSetSkillsService: PositionRulesSetSkillsService,
    private readonly positionRulesSetKeywordsService: PositionRulesSetKeywordsService,
    private readonly positionRulesSetSkillCategoriesService: PositionRulesSetSkillCategoriesService,
  ) {}

  // positionRulesSets: not routed through the upsert handler's `run`/
  // `runWithoutConflict`, for the same reason sppAwardValues.sync is not — a row
  // is keyed by (positionId, rulesSetId) rather than external ids, so there is no
  // CONFLICT to map and no entity+created shape to return. It does still go
  // through the handler's `runSync`, which owns the two classifications this
  // procedure needs: a characteristic format mismatch and a pair named twice in
  // one batch are authored-data feedback the importer reports per entry, so
  // BAD_REQUEST rather than an internal error.
  positionRulesSets(): ImplementedContractRouter<
    typeof contract.positionRulesSets
  > {
    return {
      sync: implement(contract.positionRulesSets.sync).handler(
        ({ input, errors }) =>
          this.upsertHandler.runSync(errors, () =>
            this.positionRulesSetsService.sync(input),
          ),
      ),
    };
  }

  // positions.syncRaceEras: not routed through the upsert handler's `run`/
  // `runWithoutConflict` — it syncs a race/era join, not an upsert with a
  // conflict class. It does go through `runSync`, which maps the service's
  // authored-data rejections — a position that does not exist, and a race/era
  // pair with no race_eras row — to BAD_REQUEST.
  positionSyncRaceEras(): Pick<
    ImplementedContractRouter<typeof contract.positions>,
    'syncRaceEras'
  > {
    return {
      syncRaceEras: implement(contract.positions.syncRaceEras).handler(
        ({ input, errors }) =>
          this.upsertHandler.runSync(errors, () =>
            this.positionsService.syncRaceEras(input),
          ),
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
  skillRulesSets(): ImplementedContractRouter<typeof contract.skillRulesSets> {
    return {
      sync: implement(contract.skillRulesSets.sync).handler(
        ({ input, errors }) =>
          this.upsertHandler.runSync(errors, () =>
            this.skillRulesSetsService.sync(input),
          ),
      ),
      list: implement(contract.skillRulesSets.list).handler(({ input }) =>
        this.skillRulesSetsService.listBySkill(input.skillId),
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
  positionRulesSetSkills(): ImplementedContractRouter<
    typeof contract.positionRulesSetSkills
  > {
    return {
      sync: implement(contract.positionRulesSetSkills.sync).handler(
        ({ input, errors }) =>
          this.upsertHandler.runSync(errors, () =>
            this.positionRulesSetSkillsService.sync(input),
          ),
      ),
      list: implement(contract.positionRulesSetSkills.list).handler(
        ({ input }) =>
          this.positionRulesSetSkillsService.listByPosition(input.positionId),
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
  positionRulesSetKeywords(): ImplementedContractRouter<
    typeof contract.positionRulesSetKeywords
  > {
    return {
      sync: implement(contract.positionRulesSetKeywords.sync).handler(
        ({ input, errors }) =>
          this.upsertHandler.runSync(errors, () =>
            this.positionRulesSetKeywordsService.sync(input),
          ),
      ),
      list: implement(contract.positionRulesSetKeywords.list).handler(
        ({ input }) =>
          this.positionRulesSetKeywordsService.listByPosition(input.positionId),
      ),
    };
  }

  // positionRulesSetSkillCategories: same shape as positionRulesSetKeywords
  // above, but sync only. `runSync` maps the service's authored-data
  // rejections to BAD_REQUEST: a pair with no characteristics row, a trait or
  // unique category, a category listed twice, or a pair repeated in the batch.
  positionRulesSetSkillCategories(): ImplementedContractRouter<
    typeof contract.positionRulesSetSkillCategories
  > {
    return {
      sync: implement(contract.positionRulesSetSkillCategories.sync).handler(
        ({ input, errors }) =>
          this.upsertHandler.runSync(errors, () =>
            this.positionRulesSetSkillCategoriesService.sync(input),
          ),
      ),
    };
  }
}
