import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { MaxCountTrophyRuleService } from './max-count-trophy-rule.service';
import { MaxSppSumTrophyRuleService } from './max-spp-sum-trophy-rule.service';
import { MaxTrophyLeadersService } from './max-trophy-leaders.service';
import type { MaxTrophyRule, TrophyRuleCuration } from './trophy-rule-types';

const rule: MaxTrophyRule = {
  id: 10,
  name: 'Top Scorer',
  awardRuleKind: 'max_count',
  awardRuleRole: 'consequence',
  awardRuleTieCutoff: 4,
  awardRuleThreshold: null,
  awardRuleMeasure: null,
};
const curation: TrophyRuleCuration = {
  types: { actionTypes: ['touchdown'], consequenceTypes: [] },
  excludedTypes: { actionTypes: ['mvp_award'], consequenceTypes: [] },
  eligiblePositionIds: [21],
};
const leaders = [{ playerId: 5, teamEraId: 50, figure: 7 }];

describe('MaxTrophyLeadersService', () => {
  let service: MaxTrophyLeadersService;
  let maxCount: MockProxy<MaxCountTrophyRuleService>;
  let maxSppSum: MockProxy<MaxSppSumTrophyRuleService>;

  beforeEach(async () => {
    maxCount = mock<MaxCountTrophyRuleService>();
    maxSppSum = mock<MaxSppSumTrophyRuleService>();
    const moduleRef = await Test.createTestingModule({
      providers: [
        MaxTrophyLeadersService,
        { provide: MaxCountTrophyRuleService, useValue: maxCount },
        { provide: MaxSppSumTrophyRuleService, useValue: maxSppSum },
      ],
    }).compile();
    service = moduleRef.get(MaxTrophyLeadersService);
  });

  it('counts events for a max_count rule', async () => {
    maxCount.compute.mockResolvedValue(leaders);

    await expect(
      service.compute({ rule, curation, competitionId: 3 }),
    ).resolves.toBe(leaders);
    expect(maxCount.compute).toHaveBeenCalledWith({
      competitionId: 3,
      role: 'consequence',
      types: curation.types,
      eligiblePositionIds: [21],
      tieCutoff: 4,
    });
    expect(maxSppSum.compute).not.toHaveBeenCalled();
  });

  it('sums SPP without the excluded types for a max_spp_sum rule', async () => {
    maxSppSum.compute.mockResolvedValue(leaders);

    await expect(
      service.compute({
        rule: { ...rule, awardRuleKind: 'max_spp_sum' },
        curation,
        competitionId: 3,
      }),
    ).resolves.toBe(leaders);
    expect(maxSppSum.compute).toHaveBeenCalledWith({
      competitionId: 3,
      role: 'consequence',
      types: curation.types,
      excludedTypes: curation.excludedTypes,
      eligiblePositionIds: [21],
      tieCutoff: 4,
    });
    expect(maxCount.compute).not.toHaveBeenCalled();
  });
});
