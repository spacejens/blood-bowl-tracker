import type { Db } from '@blood-bowl-tracker/db';
import { DB } from '@blood-bowl-tracker/db';
import type { QueryChain } from '@blood-bowl-tracker/db/test-helpers';
import {
  extractFilterValues,
  extractJoinColumns,
  firstCallArg,
  mockDb,
} from '@blood-bowl-tracker/db/test-helpers';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { LikePatternService } from '../shared/like-pattern.service';
import { LeaguesQueriesService } from './leagues-queries.service';

describe('LeaguesQueriesService', () => {
  let service: LeaguesQueriesService;
  let likePattern: MockProxy<LikePatternService>;

  async function build(...rowsPerQuery: unknown[][]): Promise<{
    db: Db;
    chains: QueryChain[];
  }> {
    const { db, chains } = mockDb(...rowsPerQuery);
    const moduleRef = await Test.createTestingModule({
      providers: [
        LeaguesQueriesService,
        { provide: LikePatternService, useValue: likePattern },
        { provide: DB, useValue: db },
      ],
    }).compile();
    service = moduleRef.get(LeaguesQueriesService);
    return { db, chains };
  }

  beforeEach(() => {
    likePattern = mock<LikePatternService>();
  });

  describe('countAll', () => {
    it('returns the total row count', async () => {
      const { chains } = await build([{ count: 5 }]);
      await expect(service.countAll()).resolves.toBe(5);
      expect(chains[0]?.from).toHaveBeenCalledTimes(1);
    });
  });

  describe('findById', () => {
    it('returns the matching league id and name', async () => {
      const { chains } = await build([{ id: 7, name: 'GBBL' }]);
      await expect(service.findById(7)).resolves.toEqual({
        id: 7,
        name: 'GBBL',
      });
      const query = defined(chains[0]);
      expect(query.where).toHaveBeenCalledTimes(1);
      expect(extractFilterValues(firstCallArg(query.where))).toBe(7);
    });

    it('returns undefined when no league matches', async () => {
      const { chains } = await build([]);
      await expect(service.findById(999)).resolves.toBeUndefined();
      const query = defined(chains[0]);
      expect(query.where).toHaveBeenCalledTimes(1);
      expect(extractFilterValues(firstCallArg(query.where))).toBe(999);
    });
  });

  describe('searchByNamePrefix', () => {
    it('returns leagues matching the prefix, limited', async () => {
      const rows = [
        { id: 1, name: 'GBBL' },
        { id: 2, name: 'GBBL North' },
      ];
      likePattern.escape.mockReturnValue('GBBL');
      const { chains } = await build(rows);
      await expect(service.searchByNamePrefix('GBBL', 25)).resolves.toEqual(
        rows,
      );
      expect(chains[0]?.limit).toHaveBeenCalledWith(25);
    });

    it('escapes LIKE metacharacters in the prefix before matching', async () => {
      likePattern.escape.mockReturnValue('50\\%\\_\\\\off');
      const { chains } = await build([]);

      await service.searchByNamePrefix('50%_\\off', 25);

      const query = defined(chains[0]);
      expect(query.where).toHaveBeenCalledTimes(1);
      // The escaped pattern value is passed as a raw SQL parameter chunk.
      const condition = firstCallArg(query.where) as {
        queryChunks: unknown[];
      };
      expect(condition.queryChunks).toContain('50\\%\\_\\\\off%');
    });
  });

  describe('findByName', () => {
    it('returns the league whose name matches case-insensitively', async () => {
      likePattern.escape.mockReturnValue('tloeg');
      const { chains } = await build([{ id: 3, name: 'tLoEG' }]);

      await expect(service.findByName('tloeg')).resolves.toEqual({
        id: 3,
        name: 'tLoEG',
      });

      expect(likePattern.escape).toHaveBeenCalledWith('tloeg');
      const query = defined(chains[0]);
      expect(query.where).toHaveBeenCalledTimes(1);
      // An exact (not prefix) ILIKE: the escaped name with no trailing `%`.
      const condition = firstCallArg(query.where) as {
        queryChunks: unknown[];
      };
      expect(condition.queryChunks).toContain('tloeg');
      expect(condition.queryChunks).not.toContain('tloeg%');
      expect(query.orderBy).toHaveBeenCalledTimes(1);
      expect(query.limit).toHaveBeenCalledWith(1);
    });

    it('returns undefined when no league has that name', async () => {
      likePattern.escape.mockReturnValue('Nowhere');
      await build([]);
      await expect(service.findByName('Nowhere')).resolves.toBeUndefined();
    });

    it('escapes LIKE metacharacters so they match literally', async () => {
      likePattern.escape.mockReturnValue('50\\%');
      const { chains } = await build([]);

      await service.findByName('50%');

      const condition = firstCallArg(defined(chains[0]).where) as {
        queryChunks: unknown[];
      };
      expect(condition.queryChunks).toContain('50\\%');
    });
  });

  describe('getSummariesByIds', () => {
    it('maps each league to its era count, competition count and dates', async () => {
      const { db, chains } = await build([
        {
          id: 4,
          eraCount: 3,
          competitionCount: 40,
          startDate: '2019-01-01',
          endDate: null,
        },
      ]);

      await expect(service.getSummariesByIds([4, 7])).resolves.toEqual(
        new Map([
          [
            4,
            {
              eraCount: 3,
              competitionCount: 40,
              startDate: '2019-01-01',
              endDate: null,
            },
          ],
        ]),
      );
      expect(db.select).toHaveBeenCalledTimes(1);
      const query = defined(chains[0]);
      expect(extractFilterValues(firstCallArg(query.where))).toEqual([4, 7]);
      expect(extractJoinColumns(firstCallArg(query.where))).toEqual([
        'leagues.id',
      ]);
    });

    it('returns an empty map without querying when no ids are given', async () => {
      const { db } = await build();

      await expect(service.getSummariesByIds([])).resolves.toEqual(new Map());
      expect(db.select).not.toHaveBeenCalled();
    });
  });
});
