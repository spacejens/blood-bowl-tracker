import type { Db } from '@blood-bowl-tracker/db';
import {
  DB,
  isUnplayed,
  isUpcoming,
  matches,
  matchExternalIds,
  matchTeams,
} from '@blood-bowl-tracker/db';
import type { QueryChain } from '@blood-bowl-tracker/db/test-helpers';
import {
  containsCondition,
  extractAllFilterValues,
  extractJoinColumns,
  firstCallArg,
  mockDb,
} from '@blood-bowl-tracker/db/test-helpers';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import type { Mock } from 'vitest';
import { describe, expect, it } from 'vitest';

import {
  PlannedMatchesService,
  SurplusMatchTeamsError,
} from './planned-matches.service';

describe('PlannedMatchesService', () => {
  let service: PlannedMatchesService;

  async function build(...rowsPerQuery: unknown[][]): Promise<{
    db: Db;
    chains: QueryChain[];
    transaction: Mock;
  }> {
    const { db, chains, transaction } = mockDb(...rowsPerQuery);
    const moduleRef = await Test.createTestingModule({
      providers: [PlannedMatchesService, { provide: DB, useValue: db }],
    }).compile();
    service = moduleRef.get(PlannedMatchesService);
    return { db, chains, transaction };
  }

  describe('removeUnlisted', () => {
    const storedBefore = new Date('2026-12-22T10:00:00Z');
    const remove = (...listed: string[]) =>
      service.removeUnlisted({
        competitionId: 20,
        externalSystemId: 1,
        listedExternalIds: new Set(listed),
        storedBefore,
      });

    it('flags the matches none of whose ids is listed', async () => {
      const { db, chains } = await build(
        [
          { matchId: 7, externalId: 'gone' },
          { matchId: 8, externalId: 'listed' },
          // Known by an old and a new id: either one being listed keeps it.
          { matchId: 9, externalId: 'old-id' },
          { matchId: 9, externalId: 'new-id' },
        ],
        [{ id: 7 }],
      );

      await expect(remove('listed', 'new-id')).resolves.toEqual([
        { matchId: 7, externalIds: ['gone'] },
      ]);
      expect(db.update).toHaveBeenCalledWith(matches);
      expect(chains[1]?.set).toHaveBeenCalledWith({ removed: true });
      expect(
        extractAllFilterValues(firstCallArg(defined(chains[1]).where)),
      ).toEqual([7, storedBefore]);
    });

    it("considers only the competition's upcoming matches stored before the cutoff under the system", async () => {
      const { chains } = await build([]);

      await remove();

      expect(chains[0]?.from).toHaveBeenCalledWith(matches);
      expect(chains[0]?.innerJoin.mock.calls[0]?.[0]).toBe(matchExternalIds);
      const where = firstCallArg(defined(chains[0]).where);
      expect(containsCondition(where, isUpcoming(matches))).toBe(true);
      expect(extractJoinColumns(where)).toEqual(
        expect.arrayContaining([
          'matches.competition_id',
          'matches_external_ids.external_system_id',
          'matches.updated_at',
        ]),
      );
      expect(extractAllFilterValues(where)).toEqual([20, 1, storedBefore]);
    });

    it('checks again, in the update, that the match is still upcoming', async () => {
      const { chains } = await build([{ matchId: 7, externalId: 'gone' }], []);

      // The match was played or changed between the two queries.
      await expect(remove()).resolves.toEqual([]);
      expect(
        containsCondition(
          firstCallArg(defined(chains[1]).where),
          isUpcoming(matches),
        ),
      ).toBe(true);
    });

    it('writes nothing when every match is listed', async () => {
      const { db } = await build([{ matchId: 8, externalId: 'listed' }]);

      await expect(remove('listed')).resolves.toEqual([]);
      expect(db.update).not.toHaveBeenCalled();
    });
  });

  describe('replaceTeams', () => {
    const replace = (teamEraIds: number[]) =>
      service.replaceTeams({ matchId: 7, teamEraIds });

    it('links both teams of a match that has none', async () => {
      const { db, chains, transaction } = await build([{ id: 7 }], []);

      await expect(replace([31, 32])).resolves.toEqual({ applied: true });
      expect(transaction).toHaveBeenCalledTimes(1);
      expect(db.insert).toHaveBeenCalledWith(matchTeams);
      expect(chains[2]?.values).toHaveBeenCalledWith([
        { matchId: 7, teamEraId: 31 },
        { matchId: 7, teamEraId: 32 },
      ]);
      expect(db.update).not.toHaveBeenCalledWith(matchTeams);
    });

    it('updates the row of the one team that changed', async () => {
      const { db, chains } = await build(
        [{ id: 7 }],
        [
          { id: 100, teamEraId: 31 },
          { id: 101, teamEraId: 32 },
        ],
      );

      await expect(replace([33, 31])).resolves.toEqual({ applied: true });
      expect(chains).toHaveLength(4);
      expect(db.update).toHaveBeenCalledWith(matchTeams);
      expect(chains[2]?.set).toHaveBeenCalledWith({ teamEraId: 33 });
      expect(
        extractAllFilterValues(firstCallArg(defined(chains[2]).where)),
      ).toEqual([101]);
      expect(db.insert).not.toHaveBeenCalled();
    });

    it('updates both rows when both teams changed', async () => {
      const { chains } = await build(
        [{ id: 7 }],
        [
          { id: 100, teamEraId: 31 },
          { id: 101, teamEraId: 32 },
        ],
      );

      await replace([33, 34]);

      expect(chains).toHaveLength(5);
      expect(chains[2]?.set).toHaveBeenCalledWith({ teamEraId: 33 });
      expect(
        extractAllFilterValues(firstCallArg(defined(chains[2]).where)),
      ).toEqual([100]);
      expect(chains[3]?.set).toHaveBeenCalledWith({ teamEraId: 34 });
      expect(
        extractAllFilterValues(firstCallArg(defined(chains[3]).where)),
      ).toEqual([101]);
    });

    it('replaces the stale team and inserts the missing one', async () => {
      const { chains } = await build([{ id: 7 }], [{ id: 100, teamEraId: 31 }]);

      await replace([33, 34]);

      expect(chains[2]?.set).toHaveBeenCalledWith({ teamEraId: 33 });
      expect(chains[3]?.values).toHaveBeenCalledWith([
        { matchId: 7, teamEraId: 34 },
      ]);
    });

    it('marks the match as changed when its teams change', async () => {
      const { db, chains } = await build([{ id: 7 }], []);

      await replace([31, 32]);

      expect(db.update).toHaveBeenCalledWith(matches);
      expect(chains[3]?.set).toHaveBeenCalledWith({
        updatedAt: expect.anything() as unknown,
      });
      expect(
        extractAllFilterValues(firstCallArg(defined(chains[3]).where)),
      ).toEqual([7]);
    });

    it('writes nothing when the teams are unchanged', async () => {
      const { chains } = await build(
        [{ id: 7 }],
        [
          { id: 100, teamEraId: 31 },
          { id: 101, teamEraId: 32 },
        ],
      );

      await expect(replace([32, 31])).resolves.toEqual({ applied: true });
      expect(chains).toHaveLength(2);
    });

    it('never touches the teams of a played match', async () => {
      const { chains } = await build([]);

      await expect(replace([33, 34])).resolves.toEqual({ applied: false });
      expect(chains).toHaveLength(1);
      expect(
        containsCondition(
          firstCallArg(defined(chains[0]).where),
          isUnplayed(matches),
        ),
      ).toBe(true);
      expect(chains[0]?.for).toHaveBeenCalledWith('update');
    });

    it('fails, writing nothing, for a match with surplus teams', async () => {
      const { chains } = await build(
        [{ id: 7 }],
        [
          { id: 100, teamEraId: 31 },
          { id: 101, teamEraId: 32 },
          { id: 102, teamEraId: 33 },
        ],
      );

      await expect(replace([31, 32])).rejects.toThrow(
        new SurplusMatchTeamsError(
          'Match 7 is linked to 3 teams, more than the 2 it should have, and a team link cannot be deleted.',
        ),
      );
      expect(chains).toHaveLength(2);
    });
  });
});
