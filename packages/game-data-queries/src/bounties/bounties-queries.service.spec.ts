import { DB } from '@blood-bowl-tracker/db';
import type { QueryChain } from '@blood-bowl-tracker/db/test-helpers';
import {
  extractFilterValues,
  firstCallArg,
  mockDb,
} from '@blood-bowl-tracker/db/test-helpers';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';

import { BountiesQueriesService } from './bounties-queries.service';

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
      providers: [BountiesQueriesService, { provide: DB, useValue: db }],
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
});
