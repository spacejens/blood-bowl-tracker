import type { Db } from '@blood-bowl-tracker/db';
import { DB, isPlayed, matches } from '@blood-bowl-tracker/db';
import type { QueryChain } from '@blood-bowl-tracker/db/test-helpers';
import {
  containsCondition,
  extractAllFilterValues,
  extractJoinColumns,
  firstCallArg,
  mockDb,
  sqlText,
} from '@blood-bowl-tracker/db/test-helpers';
import { MatchScopeFilterService } from '@blood-bowl-tracker/game-data';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';

import { MatchEventCountsService } from './match-event-counts.service';

describe('MatchEventCountsService', () => {
  let service: MatchEventCountsService;

  async function build(...rowsPerQuery: unknown[][]): Promise<{
    db: Db;
    chains: QueryChain[];
  }> {
    const { db, chains } = mockDb(...rowsPerQuery);
    const moduleRef = await Test.createTestingModule({
      providers: [
        MatchEventCountsService,
        MatchScopeFilterService,
        { provide: DB, useValue: db },
      ],
    }).compile();
    service = moduleRef.get(MatchEventCountsService);
    return { db, chains };
  }

  describe('countMatchEventsByPlayer', () => {
    it('returns the rows the query resolves to', async () => {
      const rows = [{ playerId: 1, name: 'Griff Oberwald', count: 7 }];
      const { db } = await build(rows);
      await expect(
        service.countMatchEventsByPlayer({
          selector: { role: 'acting', types: ['touchdown'] },
          limit: 21,
        }),
      ).resolves.toEqual(rows);
      expect(db.select).toHaveBeenCalledTimes(1);
    });

    it('joins six tables for the acting role', async () => {
      const { chains } = await build([]);
      await service.countMatchEventsByPlayer({
        selector: { role: 'acting', types: ['touchdown'] },
        limit: 21,
      });
      const query = defined(chains[0]);
      expect(query.innerJoin).toHaveBeenCalledTimes(6);
      expect(extractJoinColumns(firstCallArg(query.innerJoin, 0, 1))).toEqual([
        'players.id',
        'match_events.acting_player_id',
      ]);
      expect(extractJoinColumns(firstCallArg(query.innerJoin, 1, 1))).toEqual([
        'match_teams.id',
        'match_events.acting_match_team_id',
      ]);
      expect(query.where).toHaveBeenCalledTimes(1);
      expect(extractAllFilterValues(firstCallArg(query.where))).toEqual([
        'touchdown',
        false,
      ]);
    });

    it('applies the SQL limit to the query', async () => {
      const { chains } = await build([]);
      await service.countMatchEventsByPlayer({
        selector: { role: 'acting', types: ['touchdown'] },
        limit: 21,
      });
      expect(chains[0]?.limit).toHaveBeenCalledWith(21);
    });

    it('joins six tables for the consequence role', async () => {
      const { chains } = await build([]);
      await service.countMatchEventsByPlayer({
        selector: { role: 'consequence', types: ['sent_off'] },
        limit: 21,
      });
      const query = defined(chains[0]);
      expect(query.innerJoin).toHaveBeenCalledTimes(6);
      expect(extractJoinColumns(firstCallArg(query.innerJoin, 0, 1))).toEqual([
        'players.id',
        'match_events.consequence_player_id',
      ]);
      expect(extractJoinColumns(firstCallArg(query.innerJoin, 1, 1))).toEqual([
        'match_teams.id',
        'match_events.consequence_match_team_id',
      ]);
      expect(query.where).toHaveBeenCalledTimes(1);
      expect(extractAllFilterValues(firstCallArg(query.where))).toEqual([
        'sent_off',
        false,
      ]);
    });

    it('excludes star players from the ranking', async () => {
      const { chains } = await build([]);
      await service.countMatchEventsByPlayer({
        selector: { role: 'acting', types: ['touchdown'] },
        scope: { leagueId: 9 },
        limit: 21,
      });
      const query = defined(chains[0]);
      expect(query.innerJoin).toHaveBeenCalledTimes(6);
      expect(extractJoinColumns(firstCallArg(query.innerJoin, 5, 1))).toEqual([
        'positions.id',
        'players.position_id',
      ]);
      expect(extractAllFilterValues(firstCallArg(query.where))).toEqual([
        'touchdown',
        9,
        false,
      ]);
    });
  });

  describe('countMatchEventsByTeam', () => {
    it('returns the rows the query resolves to', async () => {
      const rows = [{ teamId: 1, name: 'Reikland Reavers', count: 4 }];
      const { db } = await build(rows);
      await expect(
        service.countMatchEventsByTeam({
          selector: { role: 'acting', types: ['touchdown'] },
          limit: 21,
        }),
      ).resolves.toEqual(rows);
      expect(db.select).toHaveBeenCalledTimes(1);
    });

    it('joins five tables for the consequence role', async () => {
      const { chains } = await build([]);
      await service.countMatchEventsByTeam({
        selector: { role: 'consequence', types: ['death'] },
        limit: 21,
      });
      const query = defined(chains[0]);
      expect(query.innerJoin).toHaveBeenCalledTimes(5);
      expect(extractJoinColumns(firstCallArg(query.innerJoin, 0, 1))).toEqual([
        'match_teams.id',
        'match_events.consequence_match_team_id',
      ]);
      expect(query.where).toHaveBeenCalledTimes(1);
      expect(extractAllFilterValues(firstCallArg(query.where))).toEqual([
        'death',
      ]);
    });

    it('also filters the consequence on the same row when an acting selector names consequence types', async () => {
      const { chains } = await build([]);
      await service.countMatchEventsByTeam({
        selector: {
          role: 'acting',
          types: ['serious_injury'],
          consequenceTypes: ['niggling_injury'],
        },
        scope: { leagueId: 9 },
        limit: 21,
      });
      // Still grouped by the acting side.
      const query = defined(chains[0]);
      expect(query.innerJoin).toHaveBeenCalledTimes(5);
      expect(extractJoinColumns(firstCallArg(query.innerJoin, 0, 1))).toEqual([
        'match_teams.id',
        'match_events.acting_match_team_id',
      ]);
      expect(query.where).toHaveBeenCalledTimes(1);
      const where = firstCallArg(query.where);
      // Action types, then consequence types, then the scope.
      expect(extractAllFilterValues(where)).toEqual([
        'serious_injury',
        'niggling_injury',
        9,
      ]);
      expect(extractJoinColumns(where)).toEqual([
        'matches.played_at',
        'match_events.action_type',
        'match_events.consequence_type',
        'eras.league_id',
      ]);
    });

    it('applies the SQL limit to the query', async () => {
      const { chains } = await build([]);
      await service.countMatchEventsByTeam({
        selector: { role: 'acting', types: ['touchdown'] },
        limit: 21,
      });
      expect(chains[0]?.limit).toHaveBeenCalledWith(21);
    });

    it('filters by league via the eras join when a leagueId is given', async () => {
      const { chains } = await build([]);
      await service.countMatchEventsByTeam({
        selector: { role: 'acting', types: ['touchdown'] },
        scope: { leagueId: 9 },
        limit: 21,
      });
      const query = defined(chains[0]);
      expect(query.where).toHaveBeenCalledTimes(1);
      expect(extractAllFilterValues(firstCallArg(query.where))).toEqual([
        'touchdown',
        9,
      ]);
      expect(
        extractJoinColumns(firstCallArg(query.where)).filter(
          (column) => column === 'eras.league_id',
        ),
      ).toHaveLength(1);
    });

    it('filters by match category when a category is given', async () => {
      const { chains } = await build([]);
      await service.countMatchEventsByTeam({
        selector: { role: 'acting', types: ['touchdown'] },
        scope: { category: 'season_final' },
        limit: 21,
      });
      const query = defined(chains[0]);
      expect(query.where).toHaveBeenCalledTimes(1);
      expect(extractAllFilterValues(firstCallArg(query.where))).toEqual([
        'touchdown',
        'season_final',
      ]);
    });

    it('filters by competition and match category together when both are given', async () => {
      const { chains } = await build([]);
      await service.countMatchEventsByTeam({
        selector: { role: 'acting', types: ['touchdown'] },
        scope: { competitionId: 30, category: 'cup_final' },
        limit: 21,
      });
      // Competition first, then match category: the filters' drill-down order.
      expect(
        extractAllFilterValues(firstCallArg(defined(chains[0]).where)),
      ).toEqual(['touchdown', 30, 'cup_final']);
    });
  });

  describe('countMatchEventsByCoach', () => {
    it('returns the rows the query resolves to', async () => {
      const rows = [{ coachId: 1, name: 'Roze Madder', count: 13 }];
      const { db } = await build(rows);
      await expect(
        service.countMatchEventsByCoach({
          selector: { role: 'acting', types: ['foul'] },
          limit: 21,
        }),
      ).resolves.toEqual(rows);
      expect(db.select).toHaveBeenCalledTimes(1);
    });

    it('joins six tables for the acting role, reaching coaches through teams', async () => {
      const { chains } = await build([]);
      await service.countMatchEventsByCoach({
        selector: { role: 'acting', types: ['foul'] },
        limit: 21,
      });
      // One more join than countMatchEventsByTeam: teams -> coaches.
      const query = defined(chains[0]);
      expect(query.innerJoin).toHaveBeenCalledTimes(6);
      expect(extractJoinColumns(firstCallArg(query.innerJoin, 0, 1))).toEqual([
        'match_teams.id',
        'match_events.acting_match_team_id',
      ]);
      expect(extractJoinColumns(firstCallArg(query.innerJoin, 5, 1))).toEqual([
        'coaches.id',
        'teams.coach_id',
      ]);
      expect(query.where).toHaveBeenCalledTimes(1);
      expect(extractAllFilterValues(firstCallArg(query.where))).toEqual([
        'foul',
      ]);
    });

    it('joins the consequence side when the selector role is consequence', async () => {
      const { chains } = await build([]);
      await service.countMatchEventsByCoach({
        selector: { role: 'consequence', types: ['death'] },
        limit: 21,
      });
      const query = defined(chains[0]);
      expect(extractJoinColumns(firstCallArg(query.innerJoin, 0, 1))).toEqual([
        'match_teams.id',
        'match_events.consequence_match_team_id',
      ]);
      expect(extractAllFilterValues(firstCallArg(query.where))).toEqual([
        'death',
      ]);
    });

    it('applies the SQL limit to the query', async () => {
      const { chains } = await build([]);
      await service.countMatchEventsByCoach({
        selector: { role: 'acting', types: ['foul'] },
        limit: 21,
      });
      expect(chains[0]?.limit).toHaveBeenCalledWith(21);
    });

    it('filters by league, era and competition when the scope is given', async () => {
      const { chains } = await build([]);
      await service.countMatchEventsByCoach({
        selector: { role: 'acting', types: ['foul'] },
        scope: { leagueId: 9, eraId: 20, competitionId: 30 },
        limit: 21,
      });
      const query = defined(chains[0]);
      expect(query.where).toHaveBeenCalledTimes(1);
      expect(extractAllFilterValues(firstCallArg(query.where))).toEqual([
        'foul',
        9,
        20,
        30,
      ]);
      expect(
        extractJoinColumns(firstCallArg(query.where)).filter(
          (column) => column === 'eras.league_id',
        ),
      ).toHaveLength(1);
    });
  });

  describe('countMatchEventsForPlayer', () => {
    it('returns the single count the query resolves to', async () => {
      await build([{ count: 7 }]);
      await expect(
        service.countMatchEventsForPlayer({
          playerId: 1,
          selector: { role: 'acting', types: ['touchdown'] },
        }),
      ).resolves.toBe(7);
    });

    it('filters by the acting player id alongside the type list', async () => {
      const { chains } = await build([{ count: 0 }]);
      await service.countMatchEventsForPlayer({
        playerId: 42,
        selector: { role: 'acting', types: ['mvp_award'] },
      });
      const query = defined(chains[0]);
      expect(query.innerJoin).toHaveBeenCalledTimes(5);
      expect(extractJoinColumns(firstCallArg(query.innerJoin, 0, 1))).toEqual([
        'players.id',
        'match_events.acting_player_id',
      ]);
      expect(extractJoinColumns(firstCallArg(query.innerJoin, 1, 1))).toEqual([
        'match_teams.id',
        'match_events.acting_match_team_id',
      ]);
      expect(query.where).toHaveBeenCalledTimes(1);
      // The where clause folds together the type-list inArray and the
      // eq(players.id, playerId) filter, so both the type and the id appear.
      expect(extractAllFilterValues(firstCallArg(query.where))).toEqual([
        'mvp_award',
        42,
      ]);
    });

    it('joins the consequence player and side when the selector role is consequence', async () => {
      const { chains } = await build([{ count: 0 }]);
      await service.countMatchEventsForPlayer({
        playerId: 42,
        selector: { role: 'consequence', types: ['sent_off'] },
      });
      const query = defined(chains[0]);
      expect(extractJoinColumns(firstCallArg(query.innerJoin, 0, 1))).toEqual([
        'players.id',
        'match_events.consequence_player_id',
      ]);
      expect(extractJoinColumns(firstCallArg(query.innerJoin, 1, 1))).toEqual([
        'match_teams.id',
        'match_events.consequence_match_team_id',
      ]);
    });
  });

  describe('sumExpensiveMistakesByTeam', () => {
    it('applies the SQL limit to the query', async () => {
      const { chains } = await build([]);
      await service.sumExpensiveMistakesByTeam({ limit: 21 });
      expect(chains[0]?.limit).toHaveBeenCalledWith(21);
    });

    it('returns the rows the query resolves to', async () => {
      const rows = [{ teamId: 1, name: 'Reikland Reavers', count: 150000 }];
      await build(rows);
      await expect(
        service.sumExpensiveMistakesByTeam({
          scope: { eraId: 5, competitionId: 6 },
          limit: 21,
        }),
      ).resolves.toEqual(rows);
    });

    it('sums the expensive mistake amount, coalescing an empty total to zero', async () => {
      const { db } = await build([]);
      await service.sumExpensiveMistakesByTeam({ limit: 21 });
      const fields = firstCallArg(db.select) as { count: unknown };
      expect(extractJoinColumns(fields.count)).toEqual([
        'match_events.expensive_mistake',
      ]);
      expect(sqlText(fields.count)).toBe('coalesce(sum(), 0)::int');
    });

    it('filters by league when a leagueId is given', async () => {
      const { chains } = await build([]);
      await service.sumExpensiveMistakesByTeam({
        scope: { leagueId: 9 },
        limit: 21,
      });
      const query = defined(chains[0]);
      expect(query.where).toHaveBeenCalledTimes(1);
      expect(extractAllFilterValues(firstCallArg(query.where))).toEqual([
        'expensive_mistake',
        9,
      ]);
    });
  });

  describe('listBiggestExpensiveMistakes', () => {
    it('applies the SQL limit to the query', async () => {
      const { chains } = await build([]);
      await service.listBiggestExpensiveMistakes({ limit: 21 });
      expect(chains[0]?.limit).toHaveBeenCalledWith(21);
    });

    it('returns the labelled rows the query resolves to', async () => {
      const rows = [
        {
          teamId: 1,
          name: 'Reikland Reavers',
          count: 90000,
          date: '2026-01-02',
        },
      ];
      await build(rows);
      await expect(
        service.listBiggestExpensiveMistakes({ limit: 21 }),
      ).resolves.toEqual(rows);
    });

    it('selects the match category', async () => {
      const { db } = await build([]);
      await service.listBiggestExpensiveMistakes({ limit: 21 });
      expect(
        Object.keys(firstCallArg(db.select) as Record<string, unknown>),
      ).toContain('category');
    });

    it('reports the lost amount of the event as the count', async () => {
      const { db } = await build([]);
      await service.listBiggestExpensiveMistakes({ limit: 21 });
      const fields = firstCallArg(db.select) as { count: unknown };
      expect(extractJoinColumns(fields.count)).toEqual([
        'match_events.expensive_mistake',
      ]);
    });

    it('labels each event with the UTC calendar day of its match', async () => {
      const { db } = await build([]);
      await service.listBiggestExpensiveMistakes({ limit: 21 });
      const fields = firstCallArg(db.select) as { date: unknown };
      expect(sqlText(fields.date)).toContain("( at time zone 'UTC')::date");
    });

    it('filters by league when a leagueId is given', async () => {
      const { chains } = await build([]);
      await service.listBiggestExpensiveMistakes({
        scope: { leagueId: 9 },
        limit: 21,
      });
      const query = defined(chains[0]);
      expect(query.where).toHaveBeenCalledTimes(1);
      expect(extractAllFilterValues(firstCallArg(query.where))).toEqual([
        'expensive_mistake',
        9,
      ]);
    });
  });

  describe('played matches only', () => {
    const selector = { role: 'acting', types: ['touchdown'] } as const;

    async function expectPlayed(run: () => Promise<unknown>): Promise<void> {
      const { chains } = await build([{ count: 0 }]);
      await run();
      expect(
        containsCondition(
          firstCallArg(defined(chains[0]).where),
          isPlayed(matches),
        ),
      ).toBe(true);
    }

    it('countMatchEventsByPlayer counts only played matches', () =>
      expectPlayed(() =>
        service.countMatchEventsByPlayer({ selector, limit: 21 }),
      ));

    it('countMatchEventsByTeam counts only played matches', () =>
      expectPlayed(() =>
        service.countMatchEventsByTeam({ selector, limit: 21 }),
      ));

    it('countMatchEventsByCoach counts only played matches', () =>
      expectPlayed(() =>
        service.countMatchEventsByCoach({ selector, limit: 21 }),
      ));

    it('countMatchEventsForPlayer counts only played matches', () =>
      expectPlayed(() =>
        service.countMatchEventsForPlayer({ playerId: 1, selector }),
      ));

    it('sumExpensiveMistakesByTeam sums only played matches', () =>
      expectPlayed(() => service.sumExpensiveMistakesByTeam({ limit: 21 })));

    it('listBiggestExpensiveMistakes lists only played matches', () =>
      expectPlayed(() => service.listBiggestExpensiveMistakes({ limit: 21 })));
  });
});
