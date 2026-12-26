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
  sqlText,
} from '@blood-bowl-tracker/db/test-helpers';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { LikePatternService } from '../shared/like-pattern.service';
import { SppInMatchService } from '../spp/spp-in-match.service';
import { TeamsQueriesService } from './teams-queries.service';

describe('TeamsQueriesService', () => {
  let service: TeamsQueriesService;
  let likePattern: MockProxy<LikePatternService>;
  let sppInMatch: MockProxy<SppInMatchService>;

  async function build(...rowsPerQuery: unknown[][]): Promise<{
    db: Db;
    chains: QueryChain[];
  }> {
    const { db, chains } = mockDb(...rowsPerQuery);
    const moduleRef = await Test.createTestingModule({
      providers: [
        TeamsQueriesService,
        { provide: LikePatternService, useValue: likePattern },
        { provide: SppInMatchService, useValue: sppInMatch },
        { provide: DB, useValue: db },
      ],
    }).compile();
    service = moduleRef.get(TeamsQueriesService);
    return { db, chains };
  }

  beforeEach(() => {
    likePattern = mock<LikePatternService>();
    sppInMatch = mock<SppInMatchService>();
  });

  describe('searchByNamePrefix', () => {
    it('returns id/name choices for a name prefix, capped to the limit', async () => {
      const rows = [
        { id: 1, name: '40 grinders' },
        { id: 2, name: '4th Down Doom' },
      ];
      likePattern.escape.mockReturnValue('4');
      const { chains } = await build(rows);
      await expect(service.searchByNamePrefix('4', 25)).resolves.toEqual(rows);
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
  });

  describe('findById', () => {
    it('returns the team with its race and coach names and ids', async () => {
      const row = {
        id: 7,
        name: '40 grinders',
        raceName: 'Dwarf',
        raceId: 4,
        coachName: 'Roze Madder',
        coachId: 12,
      };
      const { db, chains } = await build([row]);
      await expect(service.findById(7)).resolves.toEqual(row);
      expect(extractFilterValues(firstCallArg(defined(chains[0]).where))).toBe(
        7,
      );
      const selectArg = firstCallArg(db.select, 0, 0) as Record<
        string,
        unknown
      >;
      expect(Object.keys(selectArg)).toEqual(
        expect.arrayContaining(['raceId', 'coachId']),
      );
    });

    it('returns undefined when no team matches', async () => {
      const { chains } = await build([]);
      await expect(service.findById(999)).resolves.toBeUndefined();
      expect(extractFilterValues(firstCallArg(defined(chains[0]).where))).toBe(
        999,
      );
    });
  });

  describe('listEras', () => {
    it('returns the id/name rows the query resolves to', async () => {
      const rows = [
        { id: 3, name: 'BB2016', teamEraId: 30 },
        { id: 4, name: 'BB2020', teamEraId: 40 },
      ];
      await build(rows);
      await expect(service.listEras(7)).resolves.toEqual(rows);
    });

    it('returns an empty array when the team is linked to no eras', async () => {
      await build([]);
      await expect(service.listEras(7)).resolves.toEqual([]);
    });

    it('filters by the requested team id', async () => {
      const { chains } = await build([]);

      await service.listEras(7);

      expect(extractFilterValues(firstCallArg(defined(chains[0]).where))).toBe(
        7,
      );
    });

    it('joins team_eras to eras and orders chronologically by start date, then name', async () => {
      const rows = [
        { id: 4, name: 'BB2020', teamEraId: 40 },
        { id: 3, name: 'BB2016', teamEraId: 30 },
      ];
      const { chains } = await build(rows);

      await service.listEras(7);

      const query = defined(chains[0]);
      expect(extractJoinColumns(firstCallArg(query.innerJoin, 0, 1))).toEqual([
        'eras.id',
        'team_eras.era_id',
      ]);
      expect(extractJoinColumns(firstCallArg(query.orderBy, 0, 0))).toEqual([
        'eras.start_date',
      ]);
      expect(extractJoinColumns(firstCallArg(query.orderBy, 0, 1))).toEqual([
        'eras.name',
      ]);
    });
  });

  describe('listEras selection', () => {
    it("selects each era's team era id", async () => {
      const { db } = await build([]);

      await service.listEras(7);

      expect(Object.keys(firstCallArg(db.select) as object)).toEqual([
        'id',
        'name',
        'teamEraId',
      ]);
    });
  });

  describe('listTeamEraExternalIds', () => {
    it('returns the rows of the named system for the given team eras', async () => {
      const rows = [
        { teamEraId: 5, externalId: '220540' },
        { teamEraId: 5, externalId: 'bdc37d92-e867-4968-b3aa-ced1ff984414' },
      ];
      const { chains } = await build(rows);

      await expect(
        service.listTeamEraExternalIds([5, 6], 'tourplay.net'),
      ).resolves.toEqual(rows);
      const query = defined(chains[0]);
      expect(extractAllFilterValues(firstCallArg(query.where))).toEqual([
        5,
        6,
        'tourplay.net',
      ]);
      expect(extractJoinColumns(firstCallArg(query.innerJoin, 0, 1))).toEqual([
        'external_systems.id',
        'team_eras_external_ids.external_system_id',
      ]);
    });

    it('runs no query for no team eras', async () => {
      const { chains } = await build();

      await expect(
        service.listTeamEraExternalIds([], 'tourplay.net'),
      ).resolves.toEqual([]);
      expect(chains).toHaveLength(0);
    });
  });

  describe('getCareerSpan', () => {
    it('spans only played matches', async () => {
      const { chains } = await build([]);
      await service.getCareerSpan(7);
      expect(
        containsCondition(
          firstCallArg(defined(chains[0]).where),
          isPlayed(matches),
        ),
      ).toBe(true);
    });

    it('returns the min/max match dates for the team', async () => {
      const { chains } = await build([
        { start: '2021-09-01', end: '2023-06-10' },
      ]);
      await expect(service.getCareerSpan(7)).resolves.toEqual({
        start: '2021-09-01',
        end: '2023-06-10',
      });
      expect(extractFilterValues(firstCallArg(defined(chains[0]).where))).toBe(
        7,
      );
    });

    it('returns undefined when the team has played no matches', async () => {
      await build([{ start: null, end: null }]);
      await expect(service.getCareerSpan(7)).resolves.toBeUndefined();
    });

    it('returns undefined when the query yields no row at all', async () => {
      await build([]);
      await expect(service.getCareerSpan(7)).resolves.toBeUndefined();
    });

    it('converts the min/max match timestamps to UTC calendar days', async () => {
      const { db } = await build([{ start: '2021-09-01', end: '2023-06-10' }]);
      await service.getCareerSpan(7);
      const fields = firstCallArg(db.select) as {
        start: unknown;
        end: unknown;
      };
      expect(sqlText(fields.start)).toContain('(min(');
      expect(sqlText(fields.start)).toContain(") at time zone 'UTC')::date");
      expect(sqlText(fields.end)).toContain('(max(');
      expect(sqlText(fields.end)).toContain(") at time zone 'UTC')::date");
    });
  });

  describe('countAll', () => {
    it('returns the total row count', async () => {
      const { db } = await build([{ count: 5 }]);
      await expect(service.countAll()).resolves.toBe(5);
      expect(db.select).toHaveBeenCalledTimes(1);
    });
  });

  function expectDistinctTeamCount(db: Db): void {
    const fields = firstCallArg(db.select) as { count: unknown };
    // sqlText renders column references as empty, leaving the surrounding SQL.
    expect(sqlText(fields.count)).toBe('count(distinct )');
  }

  describe('countByEra', () => {
    it('returns the distinct team count for the era', async () => {
      const { db, chains } = await build([{ count: 12 }]);
      await expect(service.countByEra(5)).resolves.toBe(12);
      expect(db.select).toHaveBeenCalledTimes(1);
      expect(extractFilterValues(firstCallArg(defined(chains[0]).where))).toBe(
        5,
      );
      expectDistinctTeamCount(db);
    });
  });

  describe('countByLeague', () => {
    it('returns the distinct team count for the league', async () => {
      const { db, chains } = await build([{ count: 20 }]);
      await expect(service.countByLeague(9)).resolves.toBe(20);
      expect(db.select).toHaveBeenCalledTimes(1);
      const query = defined(chains[0]);
      expect(extractJoinColumns(firstCallArg(query.innerJoin, 0, 1))).toEqual([
        'eras.id',
        'team_eras.era_id',
      ]);
      expect(extractFilterValues(firstCallArg(query.where))).toBe(9);
      expectDistinctTeamCount(db);
    });
  });

  describe('countByCompetition', () => {
    it('returns the distinct team count for the competition', async () => {
      const { db, chains } = await build([{ count: 9 }]);
      await expect(service.countByCompetition(7)).resolves.toBe(9);
      expect(db.select).toHaveBeenCalledTimes(1);
      const query = defined(chains[0]);
      expect(extractJoinColumns(firstCallArg(query.innerJoin, 0, 1))).toEqual([
        'team_eras.id',
        'competition_teams.team_era_id',
      ]);
      expect(extractFilterValues(firstCallArg(query.where))).toBe(7);
      expectDistinctTeamCount(db);
    });
  });

  describe('topTeamsBySppInMatch', () => {
    it('delegates to SppInMatchService with the scope and limit', async () => {
      const rows = [
        {
          teamId: 10,
          teamName: 'Reikland Reavers',
          opponents: [{ teamId: 11, teamName: 'Gouged Eye' }],
          count: 15,
          date: '2020-03-01',
          category: 'normal' as const,
          competitionId: 30,
          competitionName: 'Season 1',
          eraName: 'Era 3',
        },
      ];
      const { db } = await build([]);
      sppInMatch.topTeamsBySppInMatch.mockResolvedValue(rows);

      await expect(
        service.topTeamsBySppInMatch({ eraId: 20 }, 21),
      ).resolves.toEqual(rows);
      expect(sppInMatch.topTeamsBySppInMatch).toHaveBeenCalledWith(
        { eraId: 20 },
        21,
      );
      expect(db.select).not.toHaveBeenCalled();
    });
  });
});
