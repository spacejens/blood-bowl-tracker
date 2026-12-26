import type { Db } from '@blood-bowl-tracker/db';
import { DB, isPlayed, matches } from '@blood-bowl-tracker/db';
import type { QueryChain } from '@blood-bowl-tracker/db/test-helpers';
import {
  containsCondition,
  extractAllFilterValues,
  extractFilterValues,
  extractJoinColumns,
  firstCallArg,
  mockDb,
} from '@blood-bowl-tracker/db/test-helpers';
import {
  CASUALTY_CAUSED_TYPES,
  COMPLETION_TYPES,
  DEATH_CAUSED_TYPES,
  DEFLECTION_TYPES,
  FACT_SCOPE_ALL_TIME,
  FOUL_TYPES,
  INTERCEPTION_TYPES,
  LASTING_INJURY_SUFFERED_TYPES,
  SENT_OFF_TYPES,
  SERIOUS_INJURY_CAUSED_TYPES,
  TOUCHDOWN_TYPES,
} from '@blood-bowl-tracker/game-data';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { PlayersQueriesService } from '../players/players-queries.service';
import { FoulsSufferedCountsService } from '../shared/fouls-suffered-counts.service';
import { MatchEventCountsService } from '../shared/match-event-counts.service';
import { MatchOutcomeCountsService } from '../shared/match-outcome-counts.service';
import { selectedKeys } from '../shared/select-assertions.test-helpers';
import { TrophyAwardCountsService } from '../shared/trophy-award-counts.service';
import { TeamsStatisticsService } from './teams-statistics.service';

describe('TeamsStatisticsService', () => {
  let service: TeamsStatisticsService;
  let matchEventCounts: MockProxy<MatchEventCountsService>;
  let foulsSufferedCounts: MockProxy<FoulsSufferedCountsService>;
  let matchOutcomeCounts: MockProxy<MatchOutcomeCountsService>;
  let players: MockProxy<PlayersQueriesService>;
  let trophyAwardCounts: MockProxy<TrophyAwardCountsService>;

  async function build(...rowsPerQuery: unknown[][]): Promise<{
    db: Db;
    chains: QueryChain[];
  }> {
    const { db, chains } = mockDb(...rowsPerQuery);
    const moduleRef = await Test.createTestingModule({
      providers: [
        TeamsStatisticsService,
        { provide: MatchEventCountsService, useValue: matchEventCounts },
        { provide: FoulsSufferedCountsService, useValue: foulsSufferedCounts },
        { provide: MatchOutcomeCountsService, useValue: matchOutcomeCounts },
        { provide: PlayersQueriesService, useValue: players },
        { provide: TrophyAwardCountsService, useValue: trophyAwardCounts },
        { provide: DB, useValue: db },
      ],
    }).compile();
    service = moduleRef.get(TeamsStatisticsService);
    return { db, chains };
  }

  beforeEach(() => {
    matchEventCounts = mock<MatchEventCountsService>();
    foulsSufferedCounts = mock<FoulsSufferedCountsService>();
    matchOutcomeCounts = mock<MatchOutcomeCountsService>();
    players = mock<PlayersQueriesService>();
    trophyAwardCounts = mock<TrophyAwardCountsService>();
  });

  describe('getTopPlayersByTotalSpp', () => {
    it('asks PlayersQueriesService for the team, capped to the limit, and returns its rows', async () => {
      const rows = [
        {
          playerId: 1,
          name: 'Griff',
          count: 42,
          positionId: 30,
          positionName: 'Blitzer',
          isStarPlayer: false,
        },
      ];
      players.topPlayersByTotalSppForTeam.mockResolvedValue(rows);
      await build();

      await expect(service.getTopPlayersByTotalSpp(7, 10)).resolves.toEqual(
        rows,
      );

      expect(players.topPlayersByTotalSppForTeam).toHaveBeenCalledWith(7, 10);
    });
  });

  describe('toplist queries', () => {
    it('countMatchesPlayedByTeam returns the rows the query resolves to', async () => {
      const rows = [
        { teamId: 1, name: '40 grinders', count: 12 },
        { teamId: 2, name: 'Reikland Reavers', count: 7 },
      ];
      const { db } = await build(rows);
      await expect(
        service.countMatchesPlayedByTeam(FACT_SCOPE_ALL_TIME, 21),
      ).resolves.toEqual(rows);
      expect(db.select).toHaveBeenCalledTimes(1);
      expect(selectedKeys(db.select)).toEqual(['teamId', 'name', 'count']);
    });

    it('countMatchesPlayedByTeam applies the SQL limit and filters by era when an eraId is given', async () => {
      const rows = [{ teamId: 1, name: '40 grinders', count: 3 }];
      const { chains } = await build(rows);
      await expect(
        service.countMatchesPlayedByTeam({ eraId: 20 }, 21),
      ).resolves.toEqual(rows);
      // The era-filtered path must add a WHERE clause.
      const query = defined(chains[0]);
      expect(query.where).toHaveBeenCalledTimes(1);
      expect(extractJoinColumns(firstCallArg(query.innerJoin, 0, 1))).toEqual([
        'match_teams.match_id',
        'matches.id',
      ]);
      expect(extractFilterValues(firstCallArg(query.where))).toBe(20);
      expect(query.limit).toHaveBeenCalledWith(21);
    });

    it.each([
      ['countMatchesWonByTeam', 'won'],
      ['countMatchesLostByTeam', 'lost'],
      ['countMatchesDrawnByTeam', 'drawn'],
    ] as const)(
      '%s asks MatchOutcomeCountsService for its own outcome and returns the rows',
      async (method, outcome) => {
        const rows = [
          { teamId: 1, name: '40 grinders', count: 6 },
          { teamId: 2, name: 'Reikland Reavers', count: 2 },
        ];
        matchOutcomeCounts.countMatchesWithOutcomeByTeam.mockResolvedValue(
          rows,
        );
        await build();

        await expect(service[method](FACT_SCOPE_ALL_TIME, 21)).resolves.toEqual(
          rows,
        );

        expect(
          matchOutcomeCounts.countMatchesWithOutcomeByTeam,
        ).toHaveBeenCalledWith({
          outcome,
          scope: FACT_SCOPE_ALL_TIME,
          limit: 21,
        });
      },
    );

    it('countCompetitionsByTeam returns the rows the query resolves to', async () => {
      const rows = [
        { teamId: 1, name: '40 grinders', count: 4 },
        { teamId: 2, name: 'Reikland Reavers', count: 4 },
      ];
      const { db } = await build(rows);
      await expect(
        service.countCompetitionsByTeam(FACT_SCOPE_ALL_TIME, 21),
      ).resolves.toEqual(rows);
      expect(db.select).toHaveBeenCalledTimes(1);
      expect(selectedKeys(db.select)).toEqual(['teamId', 'name', 'count']);
    });

    it('countCompetitionsByTeam applies the SQL limit and filters by era when an eraId is given', async () => {
      const rows = [{ teamId: 1, name: '40 grinders', count: 2 }];
      const { chains } = await build(rows);
      await expect(
        service.countCompetitionsByTeam({ eraId: 20 }, 21),
      ).resolves.toEqual(rows);
      // The era-filtered path must add a WHERE clause.
      const query = defined(chains[0]);
      expect(query.where).toHaveBeenCalledTimes(1);
      expect(extractJoinColumns(firstCallArg(query.innerJoin, 0, 1))).toEqual([
        'competition_teams.competition_id',
        'competitions.id',
      ]);
      expect(extractFilterValues(firstCallArg(query.where))).toBe(20);
      expect(query.limit).toHaveBeenCalledWith(21);
    });

    it('countCompetitionsByTeam still calls where (with undefined) when no era is given', async () => {
      const rows: unknown[] = [];
      const { chains } = await build(rows);
      await expect(
        service.countCompetitionsByTeam(FACT_SCOPE_ALL_TIME, 21),
      ).resolves.toEqual(rows);
      expect(chains[0]?.where).toHaveBeenCalledTimes(1);
    });

    it('countErasByTeam returns the rows the query resolves to', async () => {
      const rows = [
        { teamId: 1, name: '40 grinders', count: 3 },
        { teamId: 2, name: 'Reikland Reavers', count: 3 },
      ];
      const { db, chains } = await build(rows);
      await expect(service.countErasByTeam(21)).resolves.toEqual(rows);
      expect(db.select).toHaveBeenCalledTimes(1);
      expect(selectedKeys(db.select)).toEqual(['teamId', 'name', 'count']);
      const query = defined(chains[0]);
      expect(extractJoinColumns(firstCallArg(query.innerJoin, 0, 1))).toEqual([
        'teams.id',
        'team_eras.team_id',
      ]);
      expect(query.limit).toHaveBeenCalledWith(21);
    });

    it('countErasByTeam takes no era filter and issues no where clause', async () => {
      const rows = [{ teamId: 1, name: '40 grinders', count: 5 }];
      const { chains } = await build(rows);
      await expect(service.countErasByTeam(21)).resolves.toEqual(rows);
      expect(defined(chains[0]).where).not.toHaveBeenCalled();
    });

    it('countPlayersByTeam returns the rows the query resolves to, counting player rows', async () => {
      const rows = [
        { teamId: 1, name: '40 grinders', count: 31 },
        { teamId: 2, name: 'Reikland Reavers', count: 24 },
      ];
      const { db, chains } = await build(rows);
      await expect(
        service.countPlayersByTeam(FACT_SCOPE_ALL_TIME, 21),
      ).resolves.toEqual(rows);
      expect(db.select).toHaveBeenCalledTimes(1);
      expect(selectedKeys(db.select)).toEqual(['teamId', 'name', 'count']);
      const fields = firstCallArg(db.select) as { count: unknown };
      expect(extractJoinColumns(fields.count)).toEqual(['players.id']);
      expect(chains[0]?.limit).toHaveBeenCalledWith(21);
    });

    it('countPlayersByTeam joins each player to its position, team era, era and team', async () => {
      const { chains } = await build([]);
      await service.countPlayersByTeam(FACT_SCOPE_ALL_TIME, 21);
      const query = defined(chains[0]);
      expect(query.innerJoin).toHaveBeenCalledTimes(4);
      expect(extractJoinColumns(firstCallArg(query.innerJoin, 0, 1))).toEqual([
        'positions.id',
        'players.position_id',
      ]);
      expect(extractJoinColumns(firstCallArg(query.innerJoin, 1, 1))).toEqual([
        'team_eras.id',
        'players.team_era_id',
      ]);
      expect(extractJoinColumns(firstCallArg(query.innerJoin, 2, 1))).toEqual([
        'eras.id',
        'team_eras.era_id',
      ]);
      expect(extractJoinColumns(firstCallArg(query.innerJoin, 3, 1))).toEqual([
        'teams.id',
        'team_eras.team_id',
      ]);
    });

    it('countPlayersByTeam leaves out journeymen and star players when unscoped', async () => {
      const { chains } = await build([]);
      await service.countPlayersByTeam(FACT_SCOPE_ALL_TIME, 21);
      const where = firstCallArg(defined(chains[0]).where);
      expect(extractJoinColumns(where)).toEqual([
        'players.is_journeyman',
        'positions.is_star_player',
      ]);
      expect(extractAllFilterValues(where)).toEqual([false, false]);
    });

    it('countPlayersByTeam filters by league and era when given', async () => {
      const { chains } = await build([]);
      await service.countPlayersByTeam({ leagueId: 9, eraId: 20 }, 21);
      const where = firstCallArg(defined(chains[0]).where);
      expect(extractJoinColumns(where)).toEqual([
        'players.is_journeyman',
        'positions.is_star_player',
        'eras.league_id',
        'team_eras.era_id',
      ]);
      expect(extractAllFilterValues(where)).toEqual([false, false, 9, 20]);
    });

    it('countPlayersByTeam ignores a competition and match category, which a player row does not have', async () => {
      const { chains } = await build([]);
      await service.countPlayersByTeam(
        { competitionId: 30, category: 'cup_final' },
        21,
      );
      expect(
        extractAllFilterValues(firstCallArg(defined(chains[0]).where)),
      ).toEqual([false, false]);
    });

    it('countTrophiesByTeam returns the rows TrophyAwardCountsService resolves to', async () => {
      const rows = [
        { teamId: 1, name: '40 grinders', count: 5 },
        { teamId: 2, name: 'Reikland Reavers', count: 2 },
      ];
      trophyAwardCounts.countTrophiesByTeam.mockResolvedValue(rows);
      const { db } = await build();
      await expect(
        service.countTrophiesByTeam(FACT_SCOPE_ALL_TIME, 21),
      ).resolves.toEqual(rows);
      // The query itself lives on the shared service, covered by its own
      // spec; this service must not issue one of its own.
      expect(db.select).not.toHaveBeenCalled();
    });

    it('countTrophiesByTeam forwards the whole scope and limit verbatim', async () => {
      // Trophy awards carry league, era and competition scope (but no match
      // category); the shared service is what drops the category, so the whole
      // scope object is handed over unchanged.
      trophyAwardCounts.countTrophiesByTeam.mockResolvedValue([]);
      await build();
      await service.countTrophiesByTeam(
        { leagueId: 9, eraId: 20, competitionId: 30, category: 'cup_final' },
        21,
      );
      expect(trophyAwardCounts.countTrophiesByTeam).toHaveBeenCalledWith(
        { leagueId: 9, eraId: 20, competitionId: 30, category: 'cup_final' },
        21,
      );
    });

    it.each([
      ['countTouchdownsScoredByTeam', 'acting', TOUCHDOWN_TYPES],
      ['countCompletionsByTeam', 'acting', COMPLETION_TYPES],
      ['countInterceptionsByTeam', 'acting', INTERCEPTION_TYPES],
      ['countDeflectionsByTeam', 'acting', DEFLECTION_TYPES],
      ['countCasualtiesCausedByTeam', 'acting', CASUALTY_CAUSED_TYPES],
      [
        'countSeriousInjuriesCausedByTeam',
        'acting',
        SERIOUS_INJURY_CAUSED_TYPES,
      ],
      ['countDeathsCausedByTeam', 'acting', DEATH_CAUSED_TYPES],
      ['countFoulsCommittedByTeam', 'acting', FOUL_TYPES],
      ['countTimesSentOffByTeam', 'consequence', SENT_OFF_TYPES],
    ] as const)(
      '%s asks MatchEventCountsService for its own selector and returns the rows',
      async (method, role, types) => {
        const rows = [{ teamId: 1, name: '40 grinders', count: 15 }];
        matchEventCounts.countMatchEventsByTeam.mockResolvedValue(rows);
        await build();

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

    it('countLastingInjuriesCausedByTeam counts casualty actions whose own row carries a lasting consequence', async () => {
      const rows = [{ teamId: 1, name: '40 grinders', count: 3 }];
      matchEventCounts.countMatchEventsByTeam.mockResolvedValue(rows);
      await build();

      await expect(
        service.countLastingInjuriesCausedByTeam(FACT_SCOPE_ALL_TIME, 21),
      ).resolves.toEqual(rows);

      expect(matchEventCounts.countMatchEventsByTeam).toHaveBeenCalledWith({
        selector: {
          role: 'acting',
          types: CASUALTY_CAUSED_TYPES,
          consequenceTypes: LASTING_INJURY_SUFFERED_TYPES,
        },
        scope: FACT_SCOPE_ALL_TIME,
        limit: 21,
      });
    });

    it('countMatchesPlayedByTeam filters by the match category', async () => {
      const { chains } = await build([]);
      await service.countMatchesPlayedByTeam({ category: 'season_final' }, 21);
      const query = defined(chains[0]);
      expect(query.where).toHaveBeenCalledTimes(1);
      expect(extractAllFilterValues(firstCallArg(query.where))).toEqual([
        'season_final',
      ]);
    });

    it('countCompetitionsByTeam does not join matches when no category is given', async () => {
      const { chains } = await build([]);
      await service.countCompetitionsByTeam({ eraId: 20 }, 21);
      expect(chains[0]?.innerJoin).toHaveBeenCalledTimes(4);
    });

    it('countCompetitionsByTeam counts only competitions with a match of the given category', async () => {
      const { chains } = await build([]);
      await service.countCompetitionsByTeam({ category: 'cup_final' }, 21);
      // Two extra joins (match_teams, matches) carry the category filter.
      const query = defined(chains[0]);
      expect(query.innerJoin).toHaveBeenCalledTimes(6);
      expect(
        extractAllFilterValues(firstCallArg(query.innerJoin, 5, 1)),
      ).toContain('cup_final');
      expect(query.limit).toHaveBeenCalledWith(21);
    });
  });

  describe('played matches only', () => {
    it('countMatchesPlayedByTeam counts only played matches', async () => {
      const { chains } = await build([]);
      await service.countMatchesPlayedByTeam(FACT_SCOPE_ALL_TIME, 21);
      expect(
        containsCondition(
          firstCallArg(defined(chains[0]).where),
          isPlayed(matches),
        ),
      ).toBe(true);
    });

    it('countCompetitionsByTeam counts only competitions with a played match of the category', async () => {
      const { chains } = await build([]);
      await service.countCompetitionsByTeam({ category: 'cup_final' }, 21);
      expect(
        containsCondition(
          firstCallArg(defined(chains[0]).innerJoin, 5, 1),
          isPlayed(matches),
        ),
      ).toBe(true);
    });
  });

  describe('scope filters', () => {
    it('countMatchesPlayedByTeam adds no filter value for an unscoped query', async () => {
      const { chains } = await build([]);
      await service.countMatchesPlayedByTeam(FACT_SCOPE_ALL_TIME, 21);
      expect(
        extractAllFilterValues(firstCallArg(defined(chains[0]).where)),
      ).toEqual([]);
    });

    it('countCompetitionsByTeam adds no filter value for an unscoped query', async () => {
      const { chains } = await build([]);
      await service.countCompetitionsByTeam(FACT_SCOPE_ALL_TIME, 21);
      expect(
        extractAllFilterValues(firstCallArg(defined(chains[0]).where)),
      ).toEqual([]);
    });

    it('countCompetitionsByTeam filters on the league alone when no era is given', async () => {
      const { chains } = await build([]);
      await service.countCompetitionsByTeam({ leagueId: 9 }, 21);
      expect(
        extractAllFilterValues(firstCallArg(defined(chains[0]).where)),
      ).toEqual([9]);
    });

    it('countCompetitionsByTeam filters on the era alone when no league is given', async () => {
      const { chains } = await build([]);
      await service.countCompetitionsByTeam({ eraId: 20 }, 21);
      expect(
        extractAllFilterValues(firstCallArg(defined(chains[0]).where)),
      ).toEqual([20]);
    });
  });

  describe('league scoping', () => {
    it('countMatchesPlayedByTeam filters by league via the eras join', async () => {
      const { chains } = await build([]);
      await service.countMatchesPlayedByTeam({ leagueId: 9 }, 21);
      const query = defined(chains[0]);
      expect(query.where).toHaveBeenCalledTimes(1);
      expect(extractJoinColumns(firstCallArg(query.innerJoin, 2, 1))).toEqual([
        'eras.id',
        'team_eras.era_id',
      ]);
      expect(extractFilterValues(firstCallArg(query.where))).toBe(9);
    });

    it('countCompetitionsByTeam filters by league via the eras join', async () => {
      const { chains } = await build([]);
      await service.countCompetitionsByTeam({ leagueId: 9 }, 21);
      const query = defined(chains[0]);
      expect(query.where).toHaveBeenCalledTimes(1);
      expect(extractJoinColumns(firstCallArg(query.innerJoin, 2, 1))).toEqual([
        'eras.id',
        'team_eras.era_id',
      ]);
      expect(extractFilterValues(firstCallArg(query.where))).toBe(9);
    });
  });
});
