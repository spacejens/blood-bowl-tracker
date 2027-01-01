import type { Db } from '@blood-bowl-tracker/db';
import { DB } from '@blood-bowl-tracker/db';
import type { QueryChain } from '@blood-bowl-tracker/db/test-helpers';
import {
  extractAllFilterValues,
  extractJoinColumns,
  firstCallArg,
  mockDb,
  sqlText,
} from '@blood-bowl-tracker/db/test-helpers';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { LikePatternService } from '../shared/like-pattern.service';
import { StarPlayersService } from './star-players.service';

describe('StarPlayersService', () => {
  let service: StarPlayersService;
  let likePattern: MockProxy<LikePatternService>;

  async function build(...rowsPerQuery: unknown[][]): Promise<{
    db: Db;
    chains: QueryChain[];
  }> {
    const { db, chains } = mockDb(...rowsPerQuery);
    const moduleRef = await Test.createTestingModule({
      providers: [
        StarPlayersService,
        { provide: LikePatternService, useValue: likePattern },
        { provide: DB, useValue: db },
      ],
    }).compile();
    service = moduleRef.get(StarPlayersService);
    return { db, chains };
  }

  beforeEach(() => {
    likePattern = mock<LikePatternService>();
    likePattern.escape.mockImplementation((value) => value);
  });

  describe('findById', () => {
    it('returns the star identity for a star position', async () => {
      await build([{ positionId: 20, name: 'Griff Oberwald' }]);

      const result = await service.findById(20);

      expect(result).toEqual({ positionId: 20, name: 'Griff Oberwald' });
    });

    it('filters on the position id and on is_star_player', async () => {
      const { chains } = await build([{ positionId: 20, name: 'Griff' }]);

      await service.findById(20);

      expect(
        extractAllFilterValues(firstCallArg(defined(chains[0]).where)),
      ).toEqual([20, true]);
    });

    it('returns undefined when the position is not a star position', async () => {
      await build([]);

      expect(await service.findById(20)).toBeUndefined();
    });
  });

  describe('listHiresByTeam', () => {
    it('returns one row per hiring team', async () => {
      const rows = [
        {
          teamId: 1,
          teamName: 'Reikland Reavers',
          raceName: 'Human',
          coachName: 'Rita',
          hireCount: 3,
        },
        {
          teamId: 2,
          teamName: 'Gouged Eye',
          raceName: 'Orc',
          coachName: 'Bob',
          hireCount: 1,
        },
      ];
      await build(rows);

      expect(await service.listHiresByTeam(20)).toEqual(rows);
    });

    it('filters by the star position id', async () => {
      const { chains } = await build([]);

      await service.listHiresByTeam(20);

      expect(
        extractAllFilterValues(firstCallArg(defined(chains[0]).where)),
      ).toEqual([20]);
    });

    it('joins players through team eras to teams, races and coaches', async () => {
      const { chains } = await build([]);

      await service.listHiresByTeam(20);

      const joins = defined(chains[0]).innerJoin.mock.calls.map((call) =>
        extractJoinColumns(call[1]),
      );
      expect(joins).toEqual([
        ['team_eras.id', 'players.team_era_id'],
        ['teams.id', 'team_eras.team_id'],
        ['races.id', 'teams.race_id'],
        ['coaches.id', 'teams.coach_id'],
      ]);
    });

    it('groups and orders the hire totals in one query', async () => {
      const { chains } = await build([]);

      await service.listHiresByTeam(20);

      const query = defined(chains[0]);
      expect(query.groupBy).toHaveBeenCalledTimes(1);
      expect(query.orderBy).toHaveBeenCalledTimes(1);
    });

    it('orders by hire count descending, then team name ascending — the deepdive service relies on this order and does not re-sort', async () => {
      const { chains } = await build([]);

      await service.listHiresByTeam(20);

      const query = defined(chains[0]);
      const hireCountOrder = firstCallArg(query.orderBy, 0, 0);
      expect(extractJoinColumns(hireCountOrder)).toEqual(['players.id']);
      expect(sqlText(hireCountOrder)).toContain('count');
      expect(sqlText(hireCountOrder)).toContain(' desc');

      const teamNameOrder = firstCallArg(query.orderBy, 0, 1);
      expect(extractJoinColumns(teamNameOrder)).toEqual(['teams.name']);
      expect(sqlText(teamNameOrder)).toContain(' asc');
    });
  });

  describe('searchByNamePrefix', () => {
    it('returns one identity per matching star position', async () => {
      await build([{ positionId: 20, name: 'Griff Oberwald' }]);

      expect(await service.searchByNamePrefix('Gri', 25)).toEqual([
        { positionId: 20, name: 'Griff Oberwald' },
      ]);
    });

    it('escapes the prefix and filters on is_star_player', async () => {
      const { chains } = await build([]);

      await service.searchByNamePrefix('100%', 25);

      expect(likePattern.escape).toHaveBeenCalledWith('100%');
      // ilike() embeds its pattern as a raw string chunk rather than a Param,
      // so extractAllFilterValues only picks up the eq() value.
      expect(
        extractAllFilterValues(firstCallArg(defined(chains[0]).where)),
      ).toEqual([true]);
    });

    it('applies the caller-supplied limit', async () => {
      const { chains } = await build([]);

      await service.searchByNamePrefix('G', 25);

      expect(chains[0]?.limit).toHaveBeenCalledWith(25);
    });

    it('does not filter on hires, so a never-hired star is included', async () => {
      const { chains } = await build([
        { positionId: 20, name: 'Griff Oberwald' },
      ]);

      const result = await service.searchByNamePrefix('Gri', 25);

      expect(result).toEqual([{ positionId: 20, name: 'Griff Oberwald' }]);
      expect(sqlText(firstCallArg(defined(chains[0]).where))).not.toContain(
        'exists',
      );
      // No EXISTS subquery means no second captured chain.
      expect(chains).toHaveLength(1);
    });
  });

  describe('findByPlayerId', () => {
    it('returns the star identity behind one hire', async () => {
      await build([{ positionId: 20, name: 'Griff Oberwald' }]);

      expect(await service.findByPlayerId(77)).toEqual({
        positionId: 20,
        name: 'Griff Oberwald',
      });
    });

    it('filters on the player id and on is_star_player', async () => {
      const { chains } = await build([]);

      await service.findByPlayerId(77);

      expect(
        extractAllFilterValues(firstCallArg(defined(chains[0]).where)),
      ).toEqual([77, true]);
    });

    it('returns undefined for a regular (non-star) player', async () => {
      await build([]);

      expect(await service.findByPlayerId(77)).toBeUndefined();
    });
  });

  describe('listAll', () => {
    it('returns an empty catalog when there are no star positions', async () => {
      await build([]);

      expect(await service.listAll()).toEqual([]);
    });

    it('returns every star position identity', async () => {
      await build([
        { positionId: 20, name: 'Griff Oberwald' },
        { positionId: 21, name: 'Morg n Thorg' },
      ]);

      expect(await service.listAll()).toEqual([
        { positionId: 20, name: 'Griff Oberwald' },
        { positionId: 21, name: 'Morg n Thorg' },
      ]);
    });

    it('filters on is_star_player', async () => {
      const { chains } = await build([]);

      await service.listAll();

      expect(
        extractAllFilterValues(firstCallArg(defined(chains[0]).where)),
      ).toEqual([true]);
    });

    it('orders by position name ascending', async () => {
      const { chains } = await build([]);

      await service.listAll();

      const orderBy = sqlText(firstCallArg(defined(chains[0]).orderBy));
      expect(orderBy).toContain(' asc');
      expect(orderBy).not.toContain(' desc');
    });

    it('does not filter on hires, so a never-hired star is included', async () => {
      const { chains } = await build([
        { positionId: 20, name: 'Griff Oberwald' },
      ]);

      const result = await service.listAll();

      expect(result).toEqual([{ positionId: 20, name: 'Griff Oberwald' }]);
      expect(sqlText(firstCallArg(defined(chains[0]).where))).not.toContain(
        'exists',
      );
      expect(chains).toHaveLength(1);
    });
  });

  describe('countTotalHires', () => {
    it('returns one row per star position with its total hire count', async () => {
      const rows = [
        { positionId: 21, name: 'Morg n Thorg', count: 7 },
        { positionId: 20, name: 'Griff Oberwald', count: 3 },
      ];
      await build(rows);

      expect(await service.countTotalHires(21)).toEqual(rows);
    });

    it('returns an empty toplist when no star has ever been hired', async () => {
      await build([]);

      expect(await service.countTotalHires(21)).toEqual([]);
    });

    it('still requires a hire, so a never-hired star reports nothing here', async () => {
      const { chains } = await build([]);

      expect(await service.countTotalHires(5)).toEqual([]);
      const query = defined(chains[0]);
      expect(extractJoinColumns(firstCallArg(query.where))).toBeDefined();
      expect(query.innerJoin).toHaveBeenCalled();
    });

    it('filters on is_star_player, so regular positions are excluded', async () => {
      const { chains } = await build([]);

      await service.countTotalHires(21);

      expect(
        extractAllFilterValues(firstCallArg(defined(chains[0]).where)),
      ).toEqual([true]);
    });

    it('joins players to their position, so only hired stars can appear', async () => {
      const { chains } = await build([]);

      await service.countTotalHires(21);

      const joins = defined(chains[0]).innerJoin.mock.calls.map((call) =>
        extractJoinColumns(call[1]),
      );
      expect(joins).toEqual([['positions.id', 'players.position_id']]);
    });

    it('groups the hires per star position in one query', async () => {
      const { chains } = await build([]);

      await service.countTotalHires(21);

      const query = defined(chains[0]);
      expect(query.groupBy).toHaveBeenCalledTimes(1);
      expect(extractJoinColumns(defined(query.groupBy.mock.calls[0]))).toEqual([
        'positions.id',
        'positions.name',
      ]);
      expect(query.orderBy).toHaveBeenCalledTimes(1);
    });

    it('orders by hire count descending, then star name ascending — the toplist relies on this order and does not re-sort', async () => {
      const { chains } = await build([]);

      await service.countTotalHires(21);

      const query = defined(chains[0]);
      const hireCountOrder = firstCallArg(query.orderBy, 0, 0);
      expect(extractJoinColumns(hireCountOrder)).toEqual(['players.id']);
      expect(sqlText(hireCountOrder)).toContain('count');
      expect(sqlText(hireCountOrder)).toContain(' desc');

      const nameOrder = firstCallArg(query.orderBy, 0, 1);
      expect(extractJoinColumns(nameOrder)).toEqual(['positions.name']);
      expect(sqlText(nameOrder)).toContain(' asc');
    });

    it('applies the caller-supplied limit', async () => {
      const { chains } = await build([]);

      await service.countTotalHires(21);

      expect(chains[0]?.limit).toHaveBeenCalledWith(21);
    });
  });

  describe('countDistinctTeamsHired', () => {
    it('returns one row per star position with its distinct-team count', async () => {
      const rows = [
        { positionId: 21, name: 'Morg n Thorg', count: 5 },
        { positionId: 20, name: 'Griff Oberwald', count: 2 },
      ];
      await build(rows);

      expect(await service.countDistinctTeamsHired(21)).toEqual(rows);
    });

    it('returns an empty toplist when no star has ever been hired', async () => {
      await build([]);

      expect(await service.countDistinctTeamsHired(21)).toEqual([]);
    });

    it('filters on is_star_player, so regular positions are excluded', async () => {
      const { chains } = await build([]);

      await service.countDistinctTeamsHired(21);

      expect(
        extractAllFilterValues(firstCallArg(defined(chains[0]).where)),
      ).toEqual([true]);
    });

    it('joins hires through their team era up to the owning team, so eras of one team fold together', async () => {
      const { chains } = await build([]);

      await service.countDistinctTeamsHired(21);

      const joins = defined(chains[0]).innerJoin.mock.calls.map((call) =>
        extractJoinColumns(call[1]),
      );
      expect(joins).toEqual([
        ['positions.id', 'players.position_id'],
        ['team_eras.id', 'players.team_era_id'],
        ['teams.id', 'team_eras.team_id'],
      ]);
    });

    it('counts distinct teams, not hires, so a team re-hiring the same star counts once', async () => {
      const { db } = await build([]);

      await service.countDistinctTeamsHired(21);

      const selection = firstCallArg(
        (db as unknown as Record<string, unknown>).select,
      ) as { count: unknown };
      expect(sqlText(selection.count)).toContain('count(distinct');
      expect(extractJoinColumns(selection.count)).toEqual(['teams.id']);
    });

    it('groups the hires per star position in one query', async () => {
      const { chains } = await build([]);

      await service.countDistinctTeamsHired(21);

      const query = defined(chains[0]);
      expect(query.groupBy).toHaveBeenCalledTimes(1);
      expect(extractJoinColumns(defined(query.groupBy.mock.calls[0]))).toEqual([
        'positions.id',
        'positions.name',
      ]);
      expect(query.orderBy).toHaveBeenCalledTimes(1);
    });

    it('orders by distinct team count descending, then star name ascending — the toplist relies on this order and does not re-sort', async () => {
      const { chains } = await build([]);

      await service.countDistinctTeamsHired(21);

      const query = defined(chains[0]);
      const teamCountOrder = firstCallArg(query.orderBy, 0, 0);
      expect(extractJoinColumns(teamCountOrder)).toEqual(['teams.id']);
      expect(sqlText(teamCountOrder)).toContain('count(distinct');
      expect(sqlText(teamCountOrder)).toContain(' desc');

      const nameOrder = firstCallArg(query.orderBy, 0, 1);
      expect(extractJoinColumns(nameOrder)).toEqual(['positions.name']);
      expect(sqlText(nameOrder)).toContain(' asc');
    });

    it('applies the caller-supplied limit', async () => {
      const { chains } = await build([]);

      await service.countDistinctTeamsHired(21);

      expect(chains[0]?.limit).toHaveBeenCalledWith(21);
    });
  });

  describe('getHireTotalsByPositionIds', () => {
    it('maps each star to its hires and hiring teams', async () => {
      await build([
        { positionId: 20, hireCount: 14, teamCount: 9 },
        { positionId: 21, hireCount: 0, teamCount: 0 },
      ]);

      expect(await service.getHireTotalsByPositionIds([20, 21, 99])).toEqual(
        new Map([
          [20, { hireCount: 14, teamCount: 9 }],
          [21, { hireCount: 0, teamCount: 0 }],
        ]),
      );
    });

    it('filters on the position ids and on is_star_player', async () => {
      const { chains } = await build([]);

      await service.getHireTotalsByPositionIds([20, 21]);

      expect(
        extractAllFilterValues(firstCallArg(defined(chains[0]).where)),
      ).toEqual([20, 21, true]);
    });

    it('outer joins the hires, so a never-hired star is kept', async () => {
      const { chains } = await build([]);

      await service.getHireTotalsByPositionIds([20]);

      const query = defined(chains[0]);
      expect(query.innerJoin).not.toHaveBeenCalled();
      expect(
        query.leftJoin.mock.calls.map((call) => extractJoinColumns(call[1])),
      ).toEqual([
        ['players.position_id', 'positions.id'],
        ['team_eras.id', 'players.team_era_id'],
      ]);
    });

    it('counts hires, and teams across their eras', async () => {
      const { db } = await build([]);

      await service.getHireTotalsByPositionIds([20]);

      const selection = firstCallArg(
        (db as unknown as Record<string, unknown>).select,
      ) as { hireCount: unknown; teamCount: unknown };
      expect(extractJoinColumns(selection.hireCount)).toEqual(['players.id']);
      expect(sqlText(selection.teamCount)).toContain('count(distinct');
      expect(extractJoinColumns(selection.teamCount)).toEqual([
        'team_eras.team_id',
      ]);
    });

    it('returns an empty map without querying when no ids are given', async () => {
      const { db } = await build([]);

      expect(await service.getHireTotalsByPositionIds([])).toEqual(new Map());
      expect(db.select).not.toHaveBeenCalled();
    });
  });
});
