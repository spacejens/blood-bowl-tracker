import { DB } from '@blood-bowl-tracker/db';
import { mockDb } from '@blood-bowl-tracker/db/test-helpers';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { MaxTrophyLeadersService } from './max-trophy-leaders.service';
import { MissingTrophyAwardsService } from './missing-trophy-awards.service';
import { CareerThresholdTrophyRuleService } from './threshold-trophy-rule.service';
import { TrophyAwardsService } from './trophy-awards.service';
import type {
  CareerThresholdTrophyRule,
  ComputableTrophyRule,
  MaxTrophyRule,
  TrophyRuleCuration,
} from './trophy-rule-types';
import { TrophyRulesService } from './trophy-rules.service';

interface Mocks {
  rules: MockProxy<TrophyRulesService>;
  maxLeaders: MockProxy<MaxTrophyLeadersService>;
  careerThreshold: MockProxy<CareerThresholdTrophyRuleService>;
  trophyAwards: MockProxy<TrophyAwardsService>;
}

const maxRule: MaxTrophyRule = {
  id: 10,
  name: 'Top Scorer',
  awardRuleKind: 'max_count',
  awardRuleRole: 'acting',
  awardRuleTieCutoff: 4,
  awardRuleThreshold: null,
  awardRuleMeasure: null,
};
const careerRule: CareerThresholdTrophyRule = {
  id: 12,
  name: 'Veteran',
  awardRuleKind: 'career_threshold',
  awardRuleRole: 'consequence',
  awardRuleTieCutoff: null,
  awardRuleThreshold: 3,
  awardRuleMeasure: 'event_count',
};
const curation: TrophyRuleCuration = {
  types: { actionTypes: ['touchdown'], consequenceTypes: [] },
  excludedTypes: { actionTypes: [], consequenceTypes: [] },
  eligiblePositionIds: undefined,
};

/**
 * Per-test factory: which rules apply and which trophies are already awarded
 * have to exist before the service is built.
 */
async function makeService(
  applicable: readonly ComputableTrophyRule[],
  awardedTrophyIds: readonly number[] = [],
): Promise<{ service: MissingTrophyAwardsService; mocks: Mocks }> {
  const { db } = mockDb(awardedTrophyIds.map((trophyId) => ({ trophyId })));
  const mocks: Mocks = {
    rules: mock<TrophyRulesService>(),
    maxLeaders: mock<MaxTrophyLeadersService>(),
    careerThreshold: mock<CareerThresholdTrophyRuleService>(),
    trophyAwards: mock<TrophyAwardsService>(),
  };
  mocks.rules.findScope.mockResolvedValue({
    competitionGroupId: 4,
    leagueId: 1,
  });
  mocks.rules.findComputable.mockResolvedValue([...applicable]);
  mocks.rules.loadCurations.mockResolvedValue(
    applicable.map((rule) => ({ rule, curation })),
  );
  mocks.maxLeaders.compute.mockResolvedValue([]);
  mocks.careerThreshold.compute.mockResolvedValue([]);
  mocks.trophyAwards.upsert.mockResolvedValue({
    trophyAward: { id: 1 },
    created: true,
  } as never);
  const moduleRef = await Test.createTestingModule({
    providers: [
      MissingTrophyAwardsService,
      { provide: DB, useValue: db },
      { provide: TrophyRulesService, useValue: mocks.rules },
      { provide: MaxTrophyLeadersService, useValue: mocks.maxLeaders },
      {
        provide: CareerThresholdTrophyRuleService,
        useValue: mocks.careerThreshold,
      },
      { provide: TrophyAwardsService, useValue: mocks.trophyAwards },
    ],
  }).compile();
  return { service: moduleRef.get(MissingTrophyAwardsService), mocks };
}

const nothing = {
  competitionId: 3,
  createdAwardCount: 0,
  awardedTrophyIds: [],
};

describe('MissingTrophyAwardsService', () => {
  it('records the leaders of a max rule', async () => {
    const { service, mocks } = await makeService([maxRule]);
    mocks.maxLeaders.compute.mockResolvedValue([
      { playerId: 5, teamEraId: 50, figure: 7 },
    ]);

    const result = await service.computeMissingAwards(3);

    expect(mocks.rules.findComputable).toHaveBeenCalledWith({
      competitionGroupId: 4,
      leagueId: 1,
    });
    expect(mocks.maxLeaders.compute).toHaveBeenCalledWith({
      rule: maxRule,
      curation,
      competitionId: 3,
    });
    expect(mocks.trophyAwards.upsert).toHaveBeenCalledWith({
      trophyId: 10,
      competitionId: 3,
      teamEraId: 50,
      playerId: 5,
    });
    expect(result).toEqual({
      competitionId: 3,
      createdAwardCount: 1,
      awardedTrophyIds: [10],
    });
  });

  it('computes a career_threshold trophy against the league', async () => {
    const { service, mocks } = await makeService([careerRule]);

    await service.computeMissingAwards(3);

    // Both scopes: the running total is league-wide, but the award only lands
    // in the competition the player actually crossed the threshold in.
    expect(mocks.careerThreshold.compute).toHaveBeenCalledWith({
      trophyId: 12,
      competitionId: 3,
      leagueId: 1,
      role: 'consequence',
      types: curation.types,
      eligiblePositionIds: undefined,
      threshold: 3,
      measure: 'event_count',
    });
    expect(mocks.maxLeaders.compute).not.toHaveBeenCalled();
  });

  it('reads nothing further when no trophy applies', async () => {
    const { service, mocks } = await makeService([]);

    await expect(service.computeMissingAwards(3)).resolves.toEqual(nothing);
    expect(mocks.rules.loadCurations).not.toHaveBeenCalled();
  });

  it('skips a trophy the source importer already awarded in this competition', async () => {
    const { service, mocks } = await makeService([maxRule], [10]);

    await expect(service.computeMissingAwards(3)).resolves.toEqual(nothing);
    expect(mocks.rules.loadCurations).not.toHaveBeenCalled();
  });

  it('still computes a career_threshold trophy already awarded in this competition', async () => {
    const { service, mocks } = await makeService(
      [maxRule, careerRule],
      [10, 12],
    );
    mocks.rules.loadCurations.mockResolvedValue([
      { rule: careerRule, curation },
    ]);

    await service.computeMissingAwards(3);

    // A lifetime trophy can legitimately be won by a second player in the same
    // competition; the per-player check inside the rule service covers it.
    expect(mocks.rules.loadCurations).toHaveBeenCalledWith([careerRule]);
    expect(mocks.careerThreshold.compute).toHaveBeenCalledTimes(1);
  });

  it('counts only awards it actually created, not ones already present', async () => {
    const { service, mocks } = await makeService([maxRule]);
    mocks.maxLeaders.compute.mockResolvedValue([
      { playerId: 5, teamEraId: 50, figure: 7 },
      { playerId: 6, teamEraId: 60, figure: 7 },
    ]);
    mocks.trophyAwards.upsert.mockResolvedValueOnce({
      trophyAward: { id: 2 },
      created: false,
    } as never);

    const result = await service.computeMissingAwards(3);

    expect(result.createdAwardCount).toBe(1);
  });

  it('reports a trophy only when it created an award', async () => {
    const { service, mocks } = await makeService([maxRule]);
    mocks.maxLeaders.compute.mockResolvedValue([
      { playerId: 5, teamEraId: 50, figure: 7 },
    ]);
    mocks.trophyAwards.upsert.mockResolvedValue({
      trophyAward: { id: 1 },
      created: false,
    } as never);

    await expect(service.computeMissingAwards(3)).resolves.toEqual(nothing);
  });

  it('accumulates the count and lists only the trophies that created awards, in order', async () => {
    const otherMaxRule: MaxTrophyRule = { ...maxRule, id: 11 };
    const { service, mocks } = await makeService([
      maxRule,
      otherMaxRule,
      careerRule,
    ]);
    mocks.maxLeaders.compute
      .mockResolvedValueOnce([{ playerId: 5, teamEraId: 50, figure: 7 }])
      .mockResolvedValueOnce([{ playerId: 6, teamEraId: 60, figure: 4 }]);
    mocks.careerThreshold.compute.mockResolvedValue([
      { playerId: 7, teamEraId: 70 },
      { playerId: 8, teamEraId: 80 },
    ]);
    mocks.trophyAwards.upsert.mockResolvedValueOnce({
      trophyAward: { id: 1 },
      created: false,
    } as never);

    await expect(service.computeMissingAwards(3)).resolves.toEqual({
      competitionId: 3,
      createdAwardCount: 3,
      awardedTrophyIds: [11, 12],
    });
  });

  it('does nothing for a competition that does not exist', async () => {
    const { service, mocks } = await makeService([maxRule]);
    mocks.rules.findScope.mockResolvedValue(undefined);

    await expect(service.computeMissingAwards(3)).resolves.toEqual(nothing);
    expect(mocks.rules.findComputable).not.toHaveBeenCalled();
  });
});
