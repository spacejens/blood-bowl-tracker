import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { MaxTrophyLeadersService } from './max-trophy-leaders.service';
import { SeasonLeadersService } from './season-leaders.service';
import type { MaxTrophyRule, TrophyRuleCuration } from './trophy-rule-types';
import { TrophyRulesService } from './trophy-rules.service';

const scope = { competitionGroupId: 4, leagueId: 1 };
const scorer: MaxTrophyRule = {
  id: 10,
  name: 'Top Scorer',
  awardRuleKind: 'max_count',
  awardRuleRole: 'acting',
  awardRuleTieCutoff: 4,
  awardRuleThreshold: null,
  awardRuleMeasure: null,
};
const spp: MaxTrophyRule = {
  ...scorer,
  id: 11,
  name: 'Most SPP',
  awardRuleKind: 'max_spp_sum',
};
const NO_TYPES = { actionTypes: [], consequenceTypes: [] };
const touchdowns: TrophyRuleCuration = {
  types: { actionTypes: ['touchdown'], consequenceTypes: [] },
  excludedTypes: NO_TYPES,
  eligiblePositionIds: undefined,
};
const everything: TrophyRuleCuration = { ...touchdowns, types: NO_TYPES };

describe('SeasonLeadersService', () => {
  let service: SeasonLeadersService;
  let rules: MockProxy<TrophyRulesService>;
  let maxLeaders: MockProxy<MaxTrophyLeadersService>;

  beforeEach(async () => {
    rules = mock<TrophyRulesService>();
    rules.findScope.mockResolvedValue(scope);
    rules.findComputable.mockResolvedValue([scorer, spp]);
    rules.loadCurations.mockResolvedValue([
      { rule: scorer, curation: touchdowns },
      { rule: spp, curation: everything },
    ]);
    maxLeaders = mock<MaxTrophyLeadersService>();
    maxLeaders.compute.mockResolvedValue([]);
    const moduleRef = await Test.createTestingModule({
      providers: [
        SeasonLeadersService,
        { provide: TrophyRulesService, useValue: rules },
        { provide: MaxTrophyLeadersService, useValue: maxLeaders },
      ],
    }).compile();
    service = moduleRef.get(SeasonLeadersService);
  });

  it('returns each flagged category with its leaders and figure, in order', async () => {
    maxLeaders.compute
      .mockResolvedValueOnce([
        { playerId: 5, teamEraId: 50, figure: 7 },
        { playerId: 6, teamEraId: 60, figure: 7 },
      ])
      .mockResolvedValueOnce([{ playerId: 5, teamEraId: 50, figure: 42 }]);

    await expect(service.find(3)).resolves.toEqual([
      {
        trophyName: 'Top Scorer',
        kind: 'max_count',
        types: touchdowns.types,
        excludedTypes: NO_TYPES,
        role: 'acting',
        restrictsPositions: false,
        figure: 7,
        playerIds: [5, 6],
      },
      {
        trophyName: 'Most SPP',
        kind: 'max_spp_sum',
        types: NO_TYPES,
        excludedTypes: NO_TYPES,
        role: 'acting',
        restrictsPositions: false,
        figure: 42,
        playerIds: [5],
      },
    ]);
    expect(rules.findComputable).toHaveBeenCalledWith(scope, {
      nominatingLeaders: true,
    });
    expect(maxLeaders.compute.mock.calls).toEqual([
      [{ rule: scorer, curation: touchdowns, competitionId: 3 }],
      [{ rule: spp, curation: everything, competitionId: 3 }],
    ]);
  });

  it('says whom and what the rule leaves out', async () => {
    const excludedTypes = {
      actionTypes: ['foul'],
      consequenceTypes: [],
    } as const;
    rules.loadCurations.mockResolvedValue([
      {
        rule: { ...scorer, awardRuleRole: 'consequence' },
        curation: { ...touchdowns, excludedTypes, eligiblePositionIds: [] },
      },
    ]);
    maxLeaders.compute.mockResolvedValue([
      { playerId: 5, teamEraId: 50, figure: 7 },
    ]);

    await expect(service.find(3)).resolves.toMatchObject([
      { role: 'consequence', excludedTypes, restrictsPositions: true },
    ]);
  });

  it('lists tied players in id order, however they were found', async () => {
    maxLeaders.compute.mockResolvedValueOnce([
      { playerId: 10, teamEraId: 100, figure: 7 },
      { playerId: 9, teamEraId: 90, figure: 7 },
    ]);

    const [category] = await service.find(3);

    expect(category?.playerIds).toEqual([9, 10]);
  });

  it('leaves out a category nobody wins', async () => {
    maxLeaders.compute
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ playerId: 5, teamEraId: 50, figure: 42 }]);

    const found = await service.find(3);

    expect(found.map(({ trophyName }) => trophyName)).toEqual(['Most SPP']);
  });

  it('leaves out a career trophy, which has no leaders', async () => {
    rules.loadCurations.mockResolvedValue([
      {
        rule: { ...scorer, awardRuleKind: 'career_threshold' },
        curation: touchdowns,
      },
    ]);

    await expect(service.find(3)).resolves.toEqual([]);
    expect(maxLeaders.compute).not.toHaveBeenCalled();
  });

  it('finds nothing when no trophy is flagged', async () => {
    rules.findComputable.mockResolvedValue([]);

    await expect(service.find(3)).resolves.toEqual([]);
    expect(rules.loadCurations).not.toHaveBeenCalled();
  });

  it('finds nothing for an unknown competition', async () => {
    rules.findScope.mockResolvedValue(undefined);

    await expect(service.find(3)).resolves.toEqual([]);
    expect(rules.findComputable).not.toHaveBeenCalled();
  });
});
