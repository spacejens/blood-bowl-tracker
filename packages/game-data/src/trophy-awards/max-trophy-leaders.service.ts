import { Injectable } from '@nestjs/common';

import { MaxCountTrophyRuleService } from './max-count-trophy-rule.service';
import { MaxSppSumTrophyRuleService } from './max-spp-sum-trophy-rule.service';
import type {
  MaxTrophyRule,
  TrophyRuleCuration,
  TrophyRuleLeader,
} from './trophy-rule-types';

/** One evaluation of a rule for the most of something. */
export interface MaxTrophyLeadersOptions {
  rule: MaxTrophyRule;
  curation: TrophyRuleCuration;
  competitionId: number;
}

/**
 * Who leads a competition by one trophy's rule. Awarding a trophy and
 * nominating its leaders both ask this, so the two always agree.
 */
@Injectable()
export class MaxTrophyLeadersService {
  constructor(
    private readonly maxCount: MaxCountTrophyRuleService,
    private readonly maxSppSum: MaxSppSumTrophyRuleService,
  ) {}

  /**
   * The players sharing the top figure, or none when it is zero or more share
   * it than the cutoff allows. The database's `trophies_award_rule` check
   * gives every such rule a role and a cutoff, so the fallbacks only satisfy
   * the type system.
   */
  compute({
    rule,
    curation,
    competitionId,
  }: MaxTrophyLeadersOptions): Promise<TrophyRuleLeader[]> {
    const options = {
      competitionId,
      role: rule.awardRuleRole ?? 'acting',
      types: curation.types,
      eligiblePositionIds: curation.eligiblePositionIds,
      tieCutoff: rule.awardRuleTieCutoff ?? 1,
    };
    switch (rule.awardRuleKind) {
      case 'max_count':
        return this.maxCount.compute(options);
      case 'max_spp_sum':
        return this.maxSppSum.compute({
          ...options,
          excludedTypes: curation.excludedTypes,
        });
      default: {
        const unreachable: never = rule.awardRuleKind;
        throw new Error(`Unknown max rule kind: ${String(unreachable)}`);
      }
    }
  }
}
