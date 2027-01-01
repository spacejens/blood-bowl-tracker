import type { Db } from '@blood-bowl-tracker/db';
import {
  DB,
  isPlayed,
  matches,
  raceEras,
  races,
  teams,
} from '@blood-bowl-tracker/db';
import type { QueryChain } from '@blood-bowl-tracker/db/test-helpers';
import {
  containsCondition,
  extractAllFilterValues,
  extractFilterValues,
  extractJoinColumns,
  firstCallArg,
  mockDb,
  sqlText,
} from '@blood-bowl-tracker/db/test-helpers';
import { FACT_SCOPE_ALL_TIME } from '@blood-bowl-tracker/game-data';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { LikePatternService } from '../shared/like-pattern.service';
import { MatchOutcomeCountsService } from '../shared/match-outcome-counts.service';
import { selectedKeys } from '../shared/select-assertions.test-helpers';
import { RacesQueriesService } from './races-queries.service';

describe('RacesQueriesService', () => {
  let service: RacesQueriesService;
  let likePattern: MockProxy<LikePatternService>;
  let matchOutcomeCounts: MockProxy<MatchOutcomeCountsService>;

  async function build(...rowsPerQuery: unknown[][]): Promise<{
    db: Db;
    chains: QueryChain[];
  }> {
    const { db, chains } = mockDb(...rowsPerQuery);
    const moduleRef = await Test.createTestingModule({
      providers: [
        RacesQueriesService,
        { provide: LikePatternService, useValue: likePattern },
        { provide: MatchOutcomeCountsService, useValue: matchOutcomeCounts },
        { provide: DB, useValue: db },
      ],
    }).compile();
    service = moduleRef.get(RacesQueriesService);
    return { db, chains };
  }

  beforeEach(() => {
    likePattern = mock<LikePatternService>();
    matchOutcomeCounts = mock<MatchOutcomeCountsService>();
  });

  describe('countAll', () => {
    it('returns the total row count', async () => {
      const { db } = await build([{ count: 5 }]);
      await expect(service.countAll()).resolves.toBe(5);
      expect(db.select).toHaveBeenCalledTimes(1);
    });
  });

  describe('toplist queries', () => {
    it('countMatchesPlayedByRace returns the rows the query resolves to', async () => {
      const rows = [
        { raceId: 1, name: 'Orc', count: 40 },
        { raceId: 2, name: 'Skaven', count: 18 },
      ];
      const { db } = await build(rows);
      await expect(
        service.countMatchesPlayedByRace(FACT_SCOPE_ALL_TIME, 21),
      ).resolves.toEqual(rows);
      expect(db.select).toHaveBeenCalledTimes(1);
    });

    it('countMatchesPlayedByRace filters by era when an eraId is given', async () => {
      const rows = [{ raceId: 1, name: 'Orc', count: 6 }];
      const { chains } = await build(rows);
      await expect(
        service.countMatchesPlayedByRace({ eraId: 20 }, 21),
      ).resolves.toEqual(rows);
      const query = defined(chains[0]);
      expect(query.where).toHaveBeenCalledTimes(1);
      expect(extractFilterValues(firstCallArg(query.where))).toBe(20);
      expect(query.limit).toHaveBeenCalledWith(21);
    });

    it('countMatchesPlayedByRace filters by the match category', async () => {
      const { chains } = await build([]);
      await service.countMatchesPlayedByRace({ category: 'season_final' }, 21);
      const query = defined(chains[0]);
      expect(query.where).toHaveBeenCalledTimes(1);
      expect(extractAllFilterValues(firstCallArg(query.where))).toEqual([
        'season_final',
      ]);
      expect(extractJoinColumns(firstCallArg(query.innerJoin, 4, 1))).toEqual([
        'matches.id',
        'match_teams.match_id',
      ]);
    });

    it.each([
      ['countMatchesWonByRace', 'won'],
      ['countMatchesLostByRace', 'lost'],
      ['countMatchesDrawnByRace', 'drawn'],
    ] as const)(
      '%s asks MatchOutcomeCountsService for the %s outcome and returns the rows',
      async (method, outcome) => {
        const rows = [
          { raceId: 1, name: 'Orc', count: 14 },
          { raceId: 2, name: 'Skaven', count: 5 },
        ];
        matchOutcomeCounts.countMatchesWithOutcomeByRace.mockResolvedValue(
          rows,
        );
        await build();

        await expect(service[method]({ leagueId: 9 }, 21)).resolves.toEqual(
          rows,
        );

        expect(
          matchOutcomeCounts.countMatchesWithOutcomeByRace,
        ).toHaveBeenCalledWith({ outcome, scope: { leagueId: 9 }, limit: 21 });
      },
    );
  });

  describe('team toplists', () => {
    // Elf has never been picked: it exists only because the availability side
    // of the query keeps it, and it must come back with a count of 0.
    const rows = [
      { raceId: 3, name: 'Elf', count: 0 },
      { raceId: 2, name: 'Skaven', count: 7 },
      { raceId: 1, name: 'Orc', count: 12 },
    ];

    /**
     * All-time: chains[0] is the team-count subquery, chains[1] the
     * latest-match subquery, chains[2] the ranking query — the only one that
     * is awaited, so it is the one holding `rows`.
     */
    function buildUnscoped(): Promise<{ db: Db; chains: QueryChain[] }> {
      return build([], [], rows);
    }

    /**
     * League/era-scoped: the availability subquery is built first, so every
     * later chain shifts by one.
     */
    function buildScoped(): Promise<{ db: Db; chains: QueryChain[] }> {
      return build([], [], [], rows);
    }

    it('countTeamsByRaceDescending returns the rows the ranking query resolves to', async () => {
      const { chains } = await buildUnscoped();
      await expect(
        service.countTeamsByRaceDescending(FACT_SCOPE_ALL_TIME, 21),
      ).resolves.toEqual(rows);
      expect(chains).toHaveLength(3);
      expect(chains[2]?.limit).toHaveBeenCalledWith(21);
    });

    it('countTeamsByRaceAscending returns the rows the ranking query resolves to', async () => {
      const { chains } = await buildUnscoped();
      await expect(
        service.countTeamsByRaceAscending(FACT_SCOPE_ALL_TIME, 21),
      ).resolves.toEqual(rows);
      expect(chains).toHaveLength(3);
      expect(chains[2]?.limit).toHaveBeenCalledWith(21);
    });

    it('ranks every race and left joins the counts, so a race with no teams survives', async () => {
      const { db, chains } = await buildUnscoped();
      await service.countTeamsByRaceAscending(FACT_SCOPE_ALL_TIME, 21);
      const ranking = defined(chains[2]);
      expect(firstCallArg(ranking.from)).toBe(races);
      expect(ranking.leftJoin).toHaveBeenCalledTimes(2);
      expect(
        extractJoinColumns(firstCallArg(ranking.leftJoin, 0, 1)),
      ).toContain('races.id');
      expect(
        extractJoinColumns(firstCallArg(ranking.leftJoin, 1, 1)),
      ).toContain('races.id');
      const fields = firstCallArg(db.select, 2) as { count: unknown };
      expect(sqlText(fields.count)).toContain('coalesce');
    });

    it('counts every team of a race all-time, with no scope filter on the count itself', async () => {
      const { db, chains } = await buildScoped();
      await service.countTeamsByRaceDescending({ eraId: 20 }, 21);
      // chains[1] is the team-count subquery and chains[2] the latest-match
      // subquery: neither may narrow by the requested era. The latest-match
      // one filters on played matches only, which is not a scope.
      const teamCounts = defined(chains[1]);
      const latestMatches = defined(chains[2]);
      expect(teamCounts.where).not.toHaveBeenCalled();
      expect(extractAllFilterValues(firstCallArg(latestMatches.where))).toEqual(
        [],
      );
      expect(extractJoinColumns(firstCallArg(latestMatches.where))).toEqual([
        'matches.played_at',
      ]);
      expect(firstCallArg(teamCounts.from)).toBe(teams);
      expect(extractJoinColumns(firstCallArg(teamCounts.groupBy))).toEqual([
        'teams.race_id',
      ]);
      const countFields = firstCallArg(db.select, 1) as { count: unknown };
      expect(sqlText(countFields.count)).toContain('distinct');
    });

    it('narrows an era scope to the races available in that era, via race_eras', async () => {
      const { db, chains } = await buildScoped();
      await service.countTeamsByRaceDescending({ eraId: 20 }, 21);
      expect(chains).toHaveLength(4);
      expect(selectedKeys(db.select, 0)).toEqual(['raceId']);
      const availability = defined(chains[0]);
      expect(firstCallArg(availability.from)).toBe(raceEras);
      expect(extractAllFilterValues(firstCallArg(availability.where))).toEqual([
        20,
      ]);
      expect(
        extractJoinColumns(firstCallArg(defined(chains[3]).where)),
      ).toContain('races.id');
    });

    it('narrows a league scope to the races available in an era of that league', async () => {
      const { chains } = await buildScoped();
      await service.countTeamsByRaceAscending({ leagueId: 9 }, 21);
      expect(chains).toHaveLength(4);
      const availability = defined(chains[0]);
      expect(
        extractJoinColumns(firstCallArg(availability.innerJoin, 0, 1)),
      ).toEqual(['eras.id', 'race_eras.era_id']);
      expect(extractAllFilterValues(firstCallArg(availability.where))).toEqual([
        9,
      ]);
    });

    it('applies no availability filter when the scope is all-time', async () => {
      const { chains } = await buildUnscoped();
      await service.countTeamsByRaceDescending(FACT_SCOPE_ALL_TIME, 21);
      expect(chains).toHaveLength(3);
      expect(firstCallArg(defined(chains[2]).where)).toBeUndefined();
    });

    it('finds each race latest match through match teams and team eras', async () => {
      const { db, chains } = await buildUnscoped();
      await service.countTeamsByRaceDescending(FACT_SCOPE_ALL_TIME, 21);
      const latest = defined(chains[1]);
      expect(firstCallArg(latest.from)).toBe(matches);
      expect(extractJoinColumns(firstCallArg(latest.innerJoin, 0, 1))).toEqual([
        'match_teams.match_id',
        'matches.id',
      ]);
      expect(extractJoinColumns(firstCallArg(latest.innerJoin, 1, 1))).toEqual([
        'team_eras.id',
        'match_teams.team_era_id',
      ]);
      expect(extractJoinColumns(firstCallArg(latest.innerJoin, 2, 1))).toEqual([
        'teams.id',
        'team_eras.team_id',
      ]);
      const latestFields = firstCallArg(db.select, 1) as {
        latestMatch: unknown;
      };
      expect(sqlText(latestFields.latestMatch)).toContain('max(');
    });

    it('orders the descending toplist by count, then by the most recent match', async () => {
      const { chains } = await buildUnscoped();
      await service.countTeamsByRaceDescending(FACT_SCOPE_ALL_TIME, 21);
      const orderBy = defined(chains[2]?.orderBy.mock.calls[0]);
      expect(sqlText(orderBy[0])).toContain('coalesce');
      expect(sqlText(orderBy[0])).toContain(' desc');
      expect(sqlText(orderBy[1])).toContain(' desc');
    });

    it('orders the ascending toplist by count, then by the least recent match', async () => {
      const { chains } = await buildUnscoped();
      await service.countTeamsByRaceAscending(FACT_SCOPE_ALL_TIME, 21);
      const orderBy = defined(chains[2]?.orderBy.mock.calls[0]);
      expect(sqlText(orderBy[0])).toContain('coalesce');
      expect(sqlText(orderBy[0])).toContain(' asc');
      expect(sqlText(orderBy[0])).not.toContain(' desc');
      expect(sqlText(orderBy[1])).toContain(' asc');
      expect(sqlText(orderBy[1])).not.toContain(' desc');
    });

    it('breaks remaining ties deterministically by race name, ascending, even on the descending toplist', async () => {
      const { chains } = await buildUnscoped();
      await service.countTeamsByRaceDescending(FACT_SCOPE_ALL_TIME, 21);
      const ranking = defined(chains[2]);
      const orderBy = defined(ranking.orderBy.mock.calls[0]);
      expect(orderBy).toHaveLength(3);
      expect(extractJoinColumns(firstCallArg(ranking.orderBy, 0, 2))).toEqual([
        'races.name',
      ]);
      expect(sqlText(orderBy[2])).toContain(' asc');
    });
  });

  describe('league scoping', () => {
    it('countMatchesPlayedByRace filters by league via the eras join', async () => {
      const { chains } = await build([]);
      await service.countMatchesPlayedByRace({ leagueId: 9 }, 21);
      const query = defined(chains[0]);
      expect(query.where).toHaveBeenCalledTimes(1);
      expect(extractJoinColumns(firstCallArg(query.innerJoin, 1, 1))).toEqual([
        'eras.id',
        'team_eras.era_id',
      ]);
      expect(extractFilterValues(firstCallArg(query.where))).toBe(9);
    });
  });

  describe('countByEra', () => {
    it('returns the distinct race count for the era', async () => {
      const { db, chains } = await build([{ count: 8 }]);
      await expect(service.countByEra(5)).resolves.toBe(8);
      expect(db.select).toHaveBeenCalledTimes(1);
      expect(extractFilterValues(firstCallArg(defined(chains[0]).where))).toBe(
        5,
      );
    });
  });

  describe('countByLeague', () => {
    it('returns the distinct race count for the league', async () => {
      const { db, chains } = await build([{ count: 12 }]);
      await expect(service.countByLeague(9)).resolves.toBe(12);
      expect(db.select).toHaveBeenCalledTimes(1);
      const query = defined(chains[0]);
      expect(extractJoinColumns(firstCallArg(query.innerJoin, 0, 1))).toEqual([
        'eras.id',
        'race_eras.era_id',
      ]);
      expect(extractFilterValues(firstCallArg(query.where))).toBe(9);
    });
  });

  describe('countByCompetition', () => {
    it('returns the distinct race count for the competition', async () => {
      const { db, chains } = await build([{ count: 5 }]);
      await expect(service.countByCompetition(7)).resolves.toBe(5);
      expect(db.select).toHaveBeenCalledTimes(1);
      const query = defined(chains[0]);
      expect(extractJoinColumns(firstCallArg(query.innerJoin, 0, 1))).toEqual([
        'team_eras.id',
        'competition_teams.team_era_id',
      ]);
      expect(extractJoinColumns(firstCallArg(query.innerJoin, 1, 1))).toEqual([
        'teams.id',
        'team_eras.team_id',
      ]);
      expect(extractFilterValues(firstCallArg(query.where))).toBe(7);
    });
  });

  describe('findById', () => {
    it('returns the race row when it exists', async () => {
      const rows = [{ id: 1, name: 'Orc' }];
      await build(rows);
      await expect(service.findById(1)).resolves.toEqual({
        id: 1,
        name: 'Orc',
      });
    });

    it('returns undefined when no race matches', async () => {
      await build([]);
      await expect(service.findById(999)).resolves.toBeUndefined();
    });
  });

  describe('searchByNamePrefix', () => {
    it('returns id/name rows matching the prefix and forwards the limit', async () => {
      const rows = [{ id: 1, name: 'Orc' }];
      likePattern.escape.mockReturnValue('or');
      const { chains } = await build(rows);
      await expect(service.searchByNamePrefix('or', 25)).resolves.toEqual(rows);
      expect(chains[0]?.limit).toHaveBeenCalledWith(25);
    });

    it('matches the escaped prefix followed by a wildcard', async () => {
      likePattern.escape.mockReturnValue('50\\%\\_\\\\off');
      const { chains } = await build([]);

      await service.searchByNamePrefix('50%_\\off', 25);

      expect(likePattern.escape).toHaveBeenCalledWith('50%_\\off');
      const query = defined(chains[0]);
      expect(query.where).toHaveBeenCalledTimes(1);
      const condition = firstCallArg(query.where) as {
        queryChunks: unknown[];
      };
      expect(condition.queryChunks).toContain('50\\%\\_\\\\off%');
    });

    it('returns an empty array when nothing matches the prefix', async () => {
      likePattern.escape.mockReturnValue('zz');
      await build([]);
      await expect(service.searchByNamePrefix('zz', 25)).resolves.toEqual([]);
    });
  });

  describe('listEras', () => {
    it('returns the id/name rows the query resolves to', async () => {
      const rows = [
        { id: 3, name: 'BB2016' },
        { id: 4, name: 'BB2020' },
      ];
      await build(rows);
      await expect(service.listEras(1)).resolves.toEqual(rows);
    });

    it('returns an empty array when the race is linked to no eras', async () => {
      await build([]);
      await expect(service.listEras(1)).resolves.toEqual([]);
    });

    it('orders eras chronologically by start date, then name', async () => {
      const rows = [
        { id: 4, name: 'BB2020' },
        { id: 3, name: 'BB2016' },
      ];
      const { chains } = await build(rows);

      await service.listEras(1);

      const query = defined(chains[0]);
      expect(extractJoinColumns(firstCallArg(query.orderBy, 0, 0))).toEqual([
        'eras.start_date',
      ]);
      expect(extractJoinColumns(firstCallArg(query.orderBy, 0, 1))).toEqual([
        'eras.name',
      ]);
    });
  });

  describe('listPositionsByEra', () => {
    it('returns a flat, already-ordered row per position', async () => {
      const rows = [
        {
          eraId: 3,
          eraName: 'BB2016',
          eraStartDate: '2016-01-01',
          eraEndDate: '2019-12-31',
          id: 1,
          name: 'Blitzer',
        },
        {
          eraId: 3,
          eraName: 'BB2016',
          eraStartDate: '2016-01-01',
          eraEndDate: '2019-12-31',
          id: 2,
          name: 'Lineman',
        },
        {
          eraId: 4,
          eraName: 'BB2020',
          eraStartDate: '2020-01-01',
          eraEndDate: null,
          id: 2,
          name: 'Lineman',
        },
      ];
      await build(rows);

      await expect(service.listPositionsByEra(1)).resolves.toEqual(rows);
    });

    it("selects the era's own date range alongside its name", async () => {
      const { db } = await build([]);

      await service.listPositionsByEra(1);

      const selectArg = firstCallArg(db.select, 0, 0) as Record<
        string,
        unknown
      >;
      expect(Object.keys(selectArg)).toEqual(
        expect.arrayContaining(['eraName', 'eraStartDate', 'eraEndDate']),
      );
    });

    it('returns an empty array when the race has no positions recorded', async () => {
      await build([]);

      await expect(service.listPositionsByEra(1)).resolves.toEqual([]);
    });

    it('filters on the requested race, excludes star players, and orders by era start date then position name', async () => {
      const { chains } = await build([]);

      await service.listPositionsByEra(7);

      // and(eq(raceId), eq(isStarPlayer, false)) carries two Params, so this
      // walks the whole condition tree rather than stopping at the first
      // match — see extractAllFilterValues's own doc comment.
      const query = defined(chains[0]);
      expect(extractAllFilterValues(firstCallArg(query.where))).toEqual([
        7,
        false,
      ]);
      expect(extractJoinColumns(firstCallArg(query.orderBy, 0, 0))).toEqual([
        'eras.start_date',
      ]);
      expect(extractJoinColumns(firstCallArg(query.orderBy, 0, 2))).toEqual([
        'positions.name',
      ]);
    });
  });

  describe('played matches only', () => {
    function expectPlayed(chain: QueryChain): void {
      expect(
        containsCondition(firstCallArg(chain.where), isPlayed(matches)),
      ).toBe(true);
    }

    it('getTopTeamsByMatchesPlayed counts only played matches', async () => {
      const { chains } = await build([]);
      await service.getTopTeamsByMatchesPlayed(1, 10);
      expectPlayed(defined(chains[0]));
    });

    it('countMatchesPlayedByRace counts only played matches', async () => {
      const { chains } = await build([]);
      await service.countMatchesPlayedByRace(FACT_SCOPE_ALL_TIME, 21);
      expectPlayed(defined(chains[0]));
    });

    it('the latest-match tiebreaker considers only played matches', async () => {
      const { chains } = await build([], [], []);
      await service.countTeamsByRaceDescending(FACT_SCOPE_ALL_TIME, 21);
      const latest = chains.find(
        (c) => c.as.mock.calls[0]?.[0] === 'race_latest_matches',
      );
      expect(latest).toBeDefined();
      expectPlayed(latest as QueryChain);
    });
  });

  describe('getTopTeamsByMatchesPlayed', () => {
    it('returns the team rows (with id) and forwards the limit', async () => {
      const rows = [{ id: 9, name: 'Reikland Reavers', count: 12 }];
      const { db, chains } = await build(rows);
      await expect(service.getTopTeamsByMatchesPlayed(1, 10)).resolves.toEqual(
        rows,
      );
      const selectArg = firstCallArg(db.select, 0, 0) as Record<
        string,
        unknown
      >;
      expect(Object.keys(selectArg)).toContain('id');
      expect(chains[0]?.limit).toHaveBeenCalledWith(10);
    });

    it('returns an empty array when the race has no matches', async () => {
      await build([]);
      await expect(service.getTopTeamsByMatchesPlayed(1, 10)).resolves.toEqual(
        [],
      );
    });
  });

  describe('getTeamCountsByIds', () => {
    it('maps each race to its team count, including zero', async () => {
      const { db, chains } = await build([
        { id: 4, teamCount: 14 },
        { id: 7, teamCount: 0 },
      ]);

      await expect(service.getTeamCountsByIds([4, 7])).resolves.toEqual(
        new Map([
          [4, 14],
          [7, 0],
        ]),
      );
      expect(db.select).toHaveBeenCalledTimes(1);
      const query = defined(chains[0]);
      expect(extractFilterValues(firstCallArg(query.where))).toEqual([4, 7]);
      expect(extractJoinColumns(firstCallArg(query.where))).toEqual([
        'races.id',
      ]);
    });

    it('returns an empty map without querying when no ids are given', async () => {
      const { db } = await build();

      await expect(service.getTeamCountsByIds([])).resolves.toEqual(new Map());
      expect(db.select).not.toHaveBeenCalled();
    });
  });
});
