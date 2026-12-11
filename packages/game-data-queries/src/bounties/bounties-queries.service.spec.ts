import { DB } from '@blood-bowl-tracker/db';
import type { QueryChain } from '@blood-bowl-tracker/db/test-helpers';
import {
  extractAllFilterValues,
  extractFilterValues,
  firstCallArg,
  mockDb,
} from '@blood-bowl-tracker/db/test-helpers';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';

import { LikePatternService } from '../shared/like-pattern.service';
import { BountiesQueriesService } from './bounties-queries.service';

/** Every raw string chunk in a captured SQL condition tree (an ilike pattern). */
function rawChunks(node: unknown): unknown[] {
  if (typeof node === 'string') return [node];
  if (typeof node === 'object' && node !== null && 'queryChunks' in node) {
    return (node.queryChunks as unknown[]).flatMap(rawChunks);
  }
  return [];
}

const detail = {
  id: 7,
  playerId: 2,
  payingTeamEraId: 3,
  amount: 50000,
  reason: 'Killed our thrower',
  outcome: 'active',
  settledAt: null,
  claimingTeamEraId: null,
  claimingPlayerId: null,
  claimingMatchId: null,
  announcementMessageId: null,
  createdAt: new Date('2026-01-01'),
};

describe('BountiesQueriesService', () => {
  let service: BountiesQueriesService;

  async function build(
    ...rowsPerQuery: unknown[][]
  ): Promise<{ chains: QueryChain[] }> {
    const { db, chains } = mockDb(...rowsPerQuery);
    const moduleRef = await Test.createTestingModule({
      providers: [
        BountiesQueriesService,
        LikePatternService,
        { provide: DB, useValue: db },
      ],
    }).compile();
    service = moduleRef.get(BountiesQueriesService);
    return { chains };
  }

  describe('findById', () => {
    it('returns the bounty with that id', async () => {
      const { chains } = await build([detail]);

      await expect(service.findById(7)).resolves.toEqual(detail);
      expect(extractFilterValues(firstCallArg(chains[0].where))).toBe(7);
    });

    it('returns undefined when no bounty has that id', async () => {
      await build([]);

      await expect(service.findById(99)).resolves.toBeUndefined();
    });
  });

  describe('findByPlayer', () => {
    it("returns the player's bounties in the order the query sorts them", async () => {
      const second = { ...detail, id: 8 };
      const { chains } = await build([detail, second]);

      await expect(service.findByPlayer(2)).resolves.toEqual([detail, second]);
      expect(extractFilterValues(firstCallArg(chains[0].where))).toBe(2);
      expect(chains[0].orderBy).toHaveBeenCalledTimes(1);
    });

    it('returns an empty list for a player with no bounties', async () => {
      await build([]);

      await expect(service.findByPlayer(3)).resolves.toEqual([]);
    });
  });

  const labelled = {
    id: 7,
    playerId: 2,
    playerName: 'Grim',
    payingTeamName: 'Reavers',
    amount: 50000,
    reason: 'Killed our thrower',
    outcome: 'active',
  };

  describe('searchActiveByPlayerNamePrefix', () => {
    it('returns active bounties whose player name starts with the escaped prefix', async () => {
      const { chains } = await build([labelled]);

      await expect(
        service.searchActiveByPlayerNamePrefix('G_', 25),
      ).resolves.toEqual([labelled]);
      const where = firstCallArg(chains[0].where);
      expect(extractAllFilterValues(where)).toContain('active');
      expect(rawChunks(where)).toContain('G\\_%');
      expect(chains[0].orderBy).toHaveBeenCalledTimes(1);
      expect(chains[0].limit).toHaveBeenCalledWith(25);
    });
  });

  describe('findLabelledById', () => {
    it('returns the labelled bounty with that id', async () => {
      const { chains } = await build([labelled]);

      await expect(service.findLabelledById(7)).resolves.toEqual(labelled);
      expect(extractFilterValues(firstCallArg(chains[0].where))).toBe(7);
    });

    it('returns undefined when no bounty has that id', async () => {
      await build([]);

      await expect(service.findLabelledById(99)).resolves.toBeUndefined();
    });
  });

  describe('findTeamEraId', () => {
    it("returns the id of the team's team era in that era", async () => {
      const { chains } = await build([{ id: 12 }]);

      await expect(
        service.findTeamEraId({ teamId: 4, eraId: 5 }),
      ).resolves.toBe(12);
      expect(extractAllFilterValues(firstCallArg(chains[0].where))).toEqual(
        expect.arrayContaining([4, 5]),
      );
    });

    it('returns undefined when the team has no team era in that era', async () => {
      await build([]);

      await expect(
        service.findTeamEraId({ teamId: 4, eraId: 5 }),
      ).resolves.toBeUndefined();
    });
  });

  describe('findActiveByPlayer', () => {
    const active = {
      id: 7,
      amount: 50000,
      reason: 'Killed our thrower',
      payingTeamId: 4,
      payingTeamName: 'Reavers',
    };

    it("returns the player's active bounties with their paying team, sorted", async () => {
      const { chains } = await build([active]);

      await expect(service.findActiveByPlayer(2)).resolves.toEqual([active]);
      expect(extractAllFilterValues(firstCallArg(chains[0].where))).toEqual(
        expect.arrayContaining([2, 'active']),
      );
      expect(chains[0].innerJoin).toHaveBeenCalledTimes(2);
      expect(chains[0].orderBy).toHaveBeenCalledTimes(1);
    });
  });

  describe('findAnnouncementMessageId', () => {
    it("returns the id held by the player's most recent bounty that has one", async () => {
      const { chains } = await build([{ announcementMessageId: '111' }]);

      await expect(service.findAnnouncementMessageId(2)).resolves.toBe('111');
      expect(extractAllFilterValues(firstCallArg(chains[0].where))).toContain(
        2,
      );
      expect(chains[0].orderBy).toHaveBeenCalledTimes(1);
      expect(chains[0].limit).toHaveBeenCalledWith(1);
    });

    it('returns undefined when no bounty of the player holds one', async () => {
      await build([]);

      await expect(
        service.findAnnouncementMessageId(2),
      ).resolves.toBeUndefined();
    });
  });
});
