import type { Db } from '@blood-bowl-tracker/db';
import { DB, isPlayed, isUpcoming, matches, or } from '@blood-bowl-tracker/db';
import type { QueryChain } from '@blood-bowl-tracker/db/test-helpers';
import {
  containsCondition,
  extractAllFilterValues,
  extractFilterValues,
  extractJoinColumns,
  firstCallArg,
  mockDb,
} from '@blood-bowl-tracker/db/test-helpers';
import { FACT_SCOPE_ALL_TIME } from '@blood-bowl-tracker/game-data';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';

import { selectedKeys } from '../shared/select-assertions.test-helpers';
import { MatchesQueriesService } from './matches-queries.service';

describe('MatchesQueriesService', () => {
  let service: MatchesQueriesService;

  async function build(...rowsPerQuery: unknown[][]): Promise<{
    db: Db;
    chains: QueryChain[];
  }> {
    const { db, chains } = mockDb(...rowsPerQuery);
    const moduleRef = await Test.createTestingModule({
      providers: [MatchesQueriesService, { provide: DB, useValue: db }],
    }).compile();
    service = moduleRef.get(MatchesQueriesService);
    return { db, chains };
  }

  function expectPlayed(chain: QueryChain): void {
    expect(
      containsCondition(firstCallArg(chain.where), isPlayed(matches)),
    ).toBe(true);
  }

  // The played-match join is appended after the existing joins, so its index
  // is the number of joins the query had before it.
  function expectPlayedMatchJoin(
    chain: QueryChain,
    totalJoins: number,
    column: string,
  ): void {
    expect(chain.innerJoin).toHaveBeenCalledTimes(totalJoins);
    expect(
      extractJoinColumns(firstCallArg(chain.innerJoin, totalJoins - 1, 1)),
    ).toEqual(['matches.id', column]);
  }

  describe('countAll', () => {
    it('returns the total row count', async () => {
      const { db, chains } = await build([{ count: 5 }]);
      await expect(service.countAll()).resolves.toBe(5);
      expect(selectedKeys(db.select)).toEqual(['count']);
      expect(chains[0]?.from).toHaveBeenCalledTimes(1);
    });
  });

  describe('countAll played filter', () => {
    it('countAll counts only played matches', async () => {
      const { chains } = await build([{ count: 5 }]);
      await expect(service.countAll()).resolves.toBe(5);
      expect(
        containsCondition(
          firstCallArg(defined(chains[0]).where),
          isPlayed(matches),
        ),
      ).toBe(true);
    });
  });

  describe('countMatchEvents', () => {
    it('countMatchEvents returns the match-events row count', async () => {
      const { db } = await build([{ count: 5200 }]);
      await expect(service.countMatchEvents()).resolves.toBe(5200);
      expect(selectedKeys(db.select)).toEqual(['count']);
    });
  });

  describe('era-scoped counts', () => {
    it('countByEra returns the distinct match count for the era', async () => {
      const { db, chains } = await build([{ count: 30 }]);
      await expect(service.countByEra(5)).resolves.toBe(30);
      expect(db.select).toHaveBeenCalledTimes(1);
      expect(selectedKeys(db.select)).toEqual(['count']);
      const query = defined(chains[0]);
      expect(extractJoinColumns(firstCallArg(query.innerJoin, 0, 1))).toEqual([
        'team_eras.id',
        'match_teams.team_era_id',
      ]);
      expect(extractFilterValues(firstCallArg(query.where))).toBe(5);
    });

    it('countByEra counts only played matches', async () => {
      const { chains } = await build([{ count: 30 }]);
      await service.countByEra(5);
      const query = defined(chains[0]);
      expectPlayedMatchJoin(query, 2, 'match_teams.match_id');
      expectPlayed(query);
    });

    it('countMatchEventsByEra counts only events of played matches', async () => {
      const { chains } = await build([{ count: 210 }]);
      await service.countMatchEventsByEra(5);
      const query = defined(chains[0]);
      expectPlayedMatchJoin(query, 3, 'match_events.match_id');
      expectPlayed(query);
    });

    it('countMatchEventsByEra returns the match-event count for the era', async () => {
      const { db, chains } = await build([{ count: 210 }]);
      await expect(service.countMatchEventsByEra(5)).resolves.toBe(210);
      expect(selectedKeys(db.select)).toEqual(['count']);
      // match_events -> match_teams -> team_eras -> matches
      const query = defined(chains[0]);
      expect(query.innerJoin).toHaveBeenCalledTimes(3);
      expect(extractJoinColumns(firstCallArg(query.innerJoin, 0, 1))).toEqual([
        'match_teams.match_id',
        'match_events.match_id',
      ]);
      expect(extractJoinColumns(firstCallArg(query.innerJoin, 1, 1))).toEqual([
        'team_eras.id',
        'match_teams.team_era_id',
      ]);
      expect(extractFilterValues(firstCallArg(query.where))).toBe(5);
    });
  });

  describe('league-scoped counts', () => {
    it('countByLeague returns the distinct match count for the league', async () => {
      const { db, chains } = await build([{ count: 55 }]);
      await expect(service.countByLeague(9)).resolves.toBe(55);
      expect(db.select).toHaveBeenCalledTimes(1);
      expect(selectedKeys(db.select)).toEqual(['count']);
      const query = defined(chains[0]);
      expect(extractJoinColumns(firstCallArg(query.innerJoin, 0, 1))).toEqual([
        'team_eras.id',
        'match_teams.team_era_id',
      ]);
      expect(extractJoinColumns(firstCallArg(query.innerJoin, 1, 1))).toEqual([
        'eras.id',
        'team_eras.era_id',
      ]);
      expect(extractFilterValues(firstCallArg(query.where))).toBe(9);
    });

    it('countByLeague counts only played matches', async () => {
      const { chains } = await build([{ count: 55 }]);
      await service.countByLeague(9);
      const query = defined(chains[0]);
      expectPlayedMatchJoin(query, 3, 'match_teams.match_id');
      expectPlayed(query);
    });

    it('countMatchEventsByLeague counts only events of played matches', async () => {
      const { chains } = await build([{ count: 400 }]);
      await service.countMatchEventsByLeague(9);
      const query = defined(chains[0]);
      expectPlayedMatchJoin(query, 4, 'match_events.match_id');
      expectPlayed(query);
    });

    it('countMatchEventsByLeague returns the match-event count for the league', async () => {
      const { db, chains } = await build([{ count: 400 }]);
      await expect(service.countMatchEventsByLeague(9)).resolves.toBe(400);
      expect(selectedKeys(db.select)).toEqual(['count']);
      // match_events -> match_teams -> team_eras -> eras -> matches
      const query = defined(chains[0]);
      expect(query.innerJoin).toHaveBeenCalledTimes(4);
      expect(extractJoinColumns(firstCallArg(query.innerJoin, 0, 1))).toEqual([
        'match_teams.match_id',
        'match_events.match_id',
      ]);
      expect(extractJoinColumns(firstCallArg(query.innerJoin, 1, 1))).toEqual([
        'team_eras.id',
        'match_teams.team_era_id',
      ]);
      expect(extractJoinColumns(firstCallArg(query.innerJoin, 2, 1))).toEqual([
        'eras.id',
        'team_eras.era_id',
      ]);
      expect(extractFilterValues(firstCallArg(query.where))).toBe(9);
    });
  });

  describe('competition-scoped counts', () => {
    it('countByCompetition returns the match count for the competition', async () => {
      const { db, chains } = await build([{ count: 30 }]);
      await expect(service.countByCompetition(7)).resolves.toBe(30);
      expect(db.select).toHaveBeenCalledTimes(1);
      expect(selectedKeys(db.select)).toEqual(['count']);
      expect(extractFilterValues(firstCallArg(defined(chains[0]).where))).toBe(
        7,
      );
    });

    it('countByCompetition counts only played matches', async () => {
      const { chains } = await build([{ count: 30 }]);
      await service.countByCompetition(7);
      expect(
        containsCondition(
          firstCallArg(defined(chains[0]).where),
          isPlayed(matches),
        ),
      ).toBe(true);
    });

    it('countMatchEventsByCompetition counts only events of played matches', async () => {
      const { chains } = await build([{ count: 500 }]);
      await service.countMatchEventsByCompetition(7);
      expect(
        containsCondition(
          firstCallArg(defined(chains[0]).where),
          isPlayed(matches),
        ),
      ).toBe(true);
    });

    it('countMatchEventsByCompetition returns the match-event count for the competition', async () => {
      const { db, chains } = await build([{ count: 500 }]);
      await expect(service.countMatchEventsByCompetition(7)).resolves.toBe(500);
      expect(selectedKeys(db.select)).toEqual(['count']);
      // match_events -> matches
      const query = defined(chains[0]);
      expect(query.innerJoin).toHaveBeenCalledTimes(1);
      expect(extractJoinColumns(firstCallArg(query.innerJoin, 0, 1))).toEqual([
        'matches.id',
        'match_events.match_id',
      ]);
      expect(extractFilterValues(firstCallArg(query.where))).toBe(7);
    });

    it('countUpcomingByCompetition splits the upcoming matches into scheduled and planned', async () => {
      const { db, chains } = await build([{ total: 8, scheduled: 3 }]);
      await expect(service.countUpcomingByCompetition(7)).resolves.toEqual({
        scheduled: 3,
        planned: 5,
      });
      expect(db.select).toHaveBeenCalledTimes(1);
      expect(selectedKeys(db.select)).toEqual(['total', 'scheduled']);
      // count(scheduled_at) skips the matches without a scheduled date
      const selection = firstCallArg(db.select) as { scheduled: unknown };
      expect(extractJoinColumns(selection.scheduled)).toEqual([
        'matches.scheduled_at',
      ]);
      expect(extractFilterValues(firstCallArg(defined(chains[0]).where))).toBe(
        7,
      );
    });

    it('countUpcomingByCompetition counts only upcoming matches', async () => {
      const { chains } = await build([{ total: 8, scheduled: 3 }]);
      await service.countUpcomingByCompetition(7);
      expect(
        containsCondition(
          firstCallArg(defined(chains[0]).where),
          isUpcoming(matches),
        ),
      ).toBe(true);
    });

    it('countUpcomingByCompetition returns zeros without upcoming matches', async () => {
      await build([{ total: 0, scheduled: 0 }]);
      await expect(service.countUpcomingByCompetition(7)).resolves.toEqual({
        scheduled: 0,
        planned: 0,
      });
    });
  });

  describe('countByStatus', () => {
    it('splits the matches into planned, scheduled and played', async () => {
      const { db } = await build([{ total: 1240, scheduled: 4, played: 1230 }]);

      await expect(service.countByStatus(FACT_SCOPE_ALL_TIME)).resolves.toEqual(
        { planned: 6, scheduled: 4, played: 1230 },
      );

      expect(db.select).toHaveBeenCalledTimes(1);
      expect(selectedKeys(db.select)).toEqual(['total', 'scheduled', 'played']);
      // Counting a column skips the matches where it is null.
      const selection = firstCallArg(db.select) as {
        scheduled: unknown;
        played: unknown;
      };
      expect(extractJoinColumns(selection.scheduled)).toEqual([
        'matches.scheduled_at',
      ]);
      expect(extractJoinColumns(selection.played)).toEqual([
        'matches.played_at',
      ]);
    });

    it('returns zeros without any matches', async () => {
      await build([{ total: 0, scheduled: 0, played: 0 }]);

      await expect(service.countByStatus(FACT_SCOPE_ALL_TIME)).resolves.toEqual(
        { planned: 0, scheduled: 0, played: 0 },
      );
    });

    it('reaches the era and league through the competition', async () => {
      const { chains } = await build([{ total: 3, scheduled: 1, played: 1 }]);

      await service.countByStatus({ leagueId: 9 });

      const query = defined(chains[0]);
      expect(query.innerJoin).toHaveBeenCalledTimes(2);
      expect(extractJoinColumns(firstCallArg(query.innerJoin, 0, 1))).toEqual([
        'competitions.id',
        'matches.competition_id',
      ]);
      expect(extractJoinColumns(firstCallArg(query.innerJoin, 1, 1))).toEqual([
        'eras.id',
        'competitions.era_id',
      ]);
    });

    it.each([
      {
        name: 'all time',
        scope: FACT_SCOPE_ALL_TIME,
        values: [],
        scopeColumns: [],
      },
      {
        name: 'a league',
        scope: { leagueId: 9 },
        values: [9],
        scopeColumns: ['eras.league_id'],
      },
      {
        name: 'an era',
        scope: { eraId: 5 },
        values: [5],
        scopeColumns: ['competitions.era_id'],
      },
      {
        name: 'a competition',
        scope: { competitionId: 7 },
        values: [7],
        scopeColumns: ['matches.competition_id'],
      },
    ])(
      'counts played and upcoming matches for $name',
      async ({ scope, values, scopeColumns }) => {
        const { chains } = await build([{ total: 3, scheduled: 1, played: 1 }]);

        await service.countByStatus(scope);

        const where = firstCallArg(defined(chains[0]).where);
        expect(
          containsCondition(
            where,
            defined(or(isPlayed(matches), isUpcoming(matches))),
          ),
        ).toBe(true);
        expect(extractAllFilterValues(where)).toEqual(values);
        // The status condition reads played_at twice and removed once.
        expect(extractJoinColumns(where)).toEqual([
          'matches.played_at',
          'matches.played_at',
          'matches.removed',
          ...scopeColumns,
        ]);
      },
    );
  });

  describe('listExternalIds', () => {
    it("returns the match's ids in the named system", async () => {
      const { chains } = await build([
        { externalId: '400a295c-6de6-4f14-bea8-422dfd85cf4e' },
        { externalId: '576264' },
      ]);

      await expect(service.listExternalIds(9, 'tourplay.net')).resolves.toEqual(
        ['400a295c-6de6-4f14-bea8-422dfd85cf4e', '576264'],
      );
      expect(
        extractAllFilterValues(firstCallArg(defined(chains[0]).where)),
      ).toEqual([9, 'tourplay.net']);
    });
  });
});
