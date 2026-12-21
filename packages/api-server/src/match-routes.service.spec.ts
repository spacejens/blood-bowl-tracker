import {
  CompetitionGroupsService,
  MatchOutcomesService,
} from '@blood-bowl-tracker/game-data';
import { Test } from '@nestjs/testing';
import { call } from '@orpc/server';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { MatchRoutesService } from './match-routes.service';

describe('MatchRoutesService', () => {
  let service: MatchRoutesService;
  let matchOutcomes: MockProxy<MatchOutcomesService>;
  let competitionGroups: MockProxy<CompetitionGroupsService>;

  beforeEach(async () => {
    matchOutcomes = mock<MatchOutcomesService>();
    competitionGroups = mock<CompetitionGroupsService>();
    const moduleRef = await Test.createTestingModule({
      providers: [
        MatchRoutesService,
        { provide: MatchOutcomesService, useValue: matchOutcomes },
        { provide: CompetitionGroupsService, useValue: competitionGroups },
      ],
    }).compile();
    service = moduleRef.get(MatchRoutesService);
  });

  it("resolves a competition's match outcomes through MatchOutcomesService", async () => {
    const expected = {
      competitionId: 7,
      resolvedMatchIds: [1, 2],
      unresolvedMatchIds: [3],
    };
    matchOutcomes.resolveForCompetition.mockResolvedValue(expected);
    const input = {
      competitionId: 7,
      overrides: [],
      tieBreaks: [{ matchId: 3, winnerTeamEraId: null }],
    };

    await expect(
      call(service.matchResolveOutcomes().resolveOutcomes, input),
    ).resolves.toEqual(expected);
    expect(matchOutcomes.resolveForCompetition).toHaveBeenCalledWith(input);
  });

  it('lists every competition group', async () => {
    const rows = [
      {
        id: 1,
        name: 'Major Season',
        leagueId: 1,
        createdAt: new Date('2026-01-01'),
      },
    ];
    competitionGroups.listAllForApi.mockResolvedValue(rows);

    await expect(
      call(service.competitionGroupsList().list, {}),
    ).resolves.toEqual(rows);
  });
});
