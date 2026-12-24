import type { Db } from '@blood-bowl-tracker/db';
import { DB } from '@blood-bowl-tracker/db';
import {
  CASUALTY_SUFFERED_TYPES,
  DEATH_SUFFERED_TYPES,
  FACT_SCOPE_ALL_TIME,
  LASTING_INJURY_SUFFERED_TYPES,
  SERIOUS_INJURY_SUFFERED_TYPES,
} from '@blood-bowl-tracker/game-data';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { PlayersQueriesService } from '../players/players-queries.service';
import { FoulsSufferedCountsService } from '../shared/fouls-suffered-counts.service';
import { MatchEventCountsService } from '../shared/match-event-counts.service';
import { MatchOutcomeCountsService } from '../shared/match-outcome-counts.service';
import { TrophyAwardCountsService } from '../shared/trophy-award-counts.service';
import { TeamsStatisticsService } from './teams-statistics.service';

describe('TeamsStatisticsService (suffered consequences & expensive mistakes)', () => {
  let service: TeamsStatisticsService;
  let matchEventCounts: MockProxy<MatchEventCountsService>;
  let foulsSufferedCounts: MockProxy<FoulsSufferedCountsService>;
  let matchOutcomeCounts: MockProxy<MatchOutcomeCountsService>;
  let players: MockProxy<PlayersQueriesService>;
  let trophyAwardCounts: MockProxy<TrophyAwardCountsService>;

  beforeEach(async () => {
    matchEventCounts = mock<MatchEventCountsService>();
    foulsSufferedCounts = mock<FoulsSufferedCountsService>();
    matchOutcomeCounts = mock<MatchOutcomeCountsService>();
    players = mock<PlayersQueriesService>();
    trophyAwardCounts = mock<TrophyAwardCountsService>();
    const moduleRef = await Test.createTestingModule({
      providers: [
        TeamsStatisticsService,
        { provide: MatchEventCountsService, useValue: matchEventCounts },
        { provide: FoulsSufferedCountsService, useValue: foulsSufferedCounts },
        { provide: MatchOutcomeCountsService, useValue: matchOutcomeCounts },
        { provide: PlayersQueriesService, useValue: players },
        { provide: TrophyAwardCountsService, useValue: trophyAwardCounts },
        { provide: DB, useValue: mock<Db>() },
      ],
    }).compile();
    service = moduleRef.get(TeamsStatisticsService);
  });

  describe('toplist queries', () => {
    it('countFoulsSufferedByTeam forwards the whole scope and the limit and returns the resolved rows', async () => {
      const rows = [{ teamId: 1, name: '40 grinders', count: 9 }];
      foulsSufferedCounts.countByTeam.mockResolvedValue(rows);
      const scope = {
        leagueId: 9,
        eraId: 20,
        competitionId: 30,
        category: 'season_final' as const,
      };

      await expect(
        service.countFoulsSufferedByTeam(scope, 21),
      ).resolves.toEqual(rows);

      expect(foulsSufferedCounts.countByTeam).toHaveBeenCalledWith(scope, 21);
    });

    it.each([
      ['countCasualtiesSufferedByTeam', 'consequence', CASUALTY_SUFFERED_TYPES],
      [
        'countSeriousInjuriesSufferedByTeam',
        'consequence',
        SERIOUS_INJURY_SUFFERED_TYPES,
      ],
      [
        'countLastingInjuriesSufferedByTeam',
        'consequence',
        LASTING_INJURY_SUFFERED_TYPES,
      ],
      ['countDeathsSufferedByTeam', 'consequence', DEATH_SUFFERED_TYPES],
    ] as const)(
      '%s asks MatchEventCountsService for its own selector and returns the rows',
      async (method, role, types) => {
        const rows = [{ teamId: 1, name: '40 grinders', count: 18 }];
        matchEventCounts.countMatchEventsByTeam.mockResolvedValue(rows);

        await expect(service[method](FACT_SCOPE_ALL_TIME, 21)).resolves.toEqual(
          rows,
        );

        expect(matchEventCounts.countMatchEventsByTeam).toHaveBeenCalledWith({
          selector: { role, types },
          scope: FACT_SCOPE_ALL_TIME,
          limit: 21,
        });
      },
    );

    it('sumExpensiveMistakesByTeam forwards the scope and limit and returns the resolved rows', async () => {
      const rows = [
        { teamId: 1, name: '40 grinders', count: 150000 },
        { teamId: 2, name: 'Reikland Reavers', count: 40000 },
      ];
      matchEventCounts.sumExpensiveMistakesByTeam.mockResolvedValue(rows);

      await expect(
        service.sumExpensiveMistakesByTeam(FACT_SCOPE_ALL_TIME, 21),
      ).resolves.toEqual(rows);

      expect(matchEventCounts.sumExpensiveMistakesByTeam).toHaveBeenCalledWith({
        scope: FACT_SCOPE_ALL_TIME,
        limit: 21,
      });
    });

    it('listBiggestExpensiveMistakes forwards the scope and limit and returns the resolved rows', async () => {
      const rows = [
        {
          teamId: 1,
          name: '40 grinders',
          count: 90000,
          date: '2026-03-04',
          category: 'normal' as const,
        },
        {
          teamId: 2,
          name: 'Gouged Eye',
          count: 60000,
          date: '2026-02-01',
          category: 'normal' as const,
        },
      ];
      matchEventCounts.listBiggestExpensiveMistakes.mockResolvedValue(rows);

      await expect(
        service.listBiggestExpensiveMistakes(FACT_SCOPE_ALL_TIME, 21),
      ).resolves.toEqual(rows);

      expect(
        matchEventCounts.listBiggestExpensiveMistakes,
      ).toHaveBeenCalledWith({ scope: FACT_SCOPE_ALL_TIME, limit: 21 });
    });
  });
});
