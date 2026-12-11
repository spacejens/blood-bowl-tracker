import type { Db } from '@blood-bowl-tracker/db';
import { bounties, bountyExternalIds, DB } from '@blood-bowl-tracker/db';
import type { QueryChain } from '@blood-bowl-tracker/db/test-helpers';
import { firstCallArg, mockDb } from '@blood-bowl-tracker/db/test-helpers';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';

import { MissingRequiredFieldError } from '../shared/missing-required-field-error';
import { BountiesService, BountyUpsertConflictError } from './bounties.service';
import { BountySettlementService } from './bounty-settlement.service';
import { BountySettlementError } from './bounty-settlement-error';

const fakeBounty = {
  id: 7,
  playerId: 2,
  payingTeamEraId: 3,
  amount: 50000,
  reason: 'Killed our thrower',
  outcome: 'active' as const,
  settledAt: null,
  claimingTeamEraId: null,
  claimingPlayerId: null,
  claimingMatchId: null,
  announcementMessageId: null,
  createdAt: new Date('2026-01-01'),
  updatedAt: new Date('2026-01-01'),
  historyVersion: 1,
  historyPeriod: '["2026-01-01 00:00:00+00",)',
};

const externalIds = [{ externalSystemId: 1, externalId: 'bounty-1' }];

const newBounty = {
  playerId: 2,
  payingTeamEraId: 3,
  amount: 50000,
  reason: 'Killed our thrower',
  externalIds,
};

describe('BountiesService', () => {
  let service: BountiesService;

  async function build(...rowsPerQuery: unknown[][]): Promise<{
    db: Db;
    chains: QueryChain[];
  }> {
    const { db, chains } = mockDb(...rowsPerQuery);
    const moduleRef = await Test.createTestingModule({
      providers: [
        BountiesService,
        BountySettlementService,
        { provide: DB, useValue: db },
      ],
    }).compile();
    service = moduleRef.get(BountiesService);
    return { db, chains };
  }

  describe('upsert', () => {
    it('creates a bounty when no external id matches', async () => {
      // query 0: external-id lookup finds nothing; query 1: the insert
      // returns the row; query 2: the external id is inserted.
      const { db, chains } = await build([], [fakeBounty], []);

      await expect(service.upsert(newBounty)).resolves.toEqual({
        bounty: fakeBounty,
        created: true,
      });
      expect(chains).toHaveLength(3);
      expect(db.insert).toHaveBeenCalledWith(bounties);
      expect(db.insert).toHaveBeenCalledWith(bountyExternalIds);
      expect(firstCallArg(chains[1].values)).toEqual({
        playerId: 2,
        payingTeamEraId: 3,
        amount: 50000,
        reason: 'Killed our thrower',
      });
      expect(firstCallArg(chains[2].values)).toEqual([
        { bountyId: 7, externalSystemId: 1, externalId: 'bounty-1' },
      ]);
    });

    it('inserts an external-id pair repeated in the request only once', async () => {
      const { chains } = await build([], [fakeBounty], []);

      await service.upsert({
        ...newBounty,
        externalIds: [
          ...externalIds,
          ...externalIds,
          { externalSystemId: 2, externalId: 'bounty-1' },
        ],
      });

      expect(firstCallArg(chains[2].values)).toEqual([
        { bountyId: 7, externalSystemId: 1, externalId: 'bounty-1' },
        { bountyId: 7, externalSystemId: 2, externalId: 'bounty-1' },
      ]);
    });

    it('updates the bounty its external id names, overlaying only what was supplied', async () => {
      // query 0: the lookup finds bounty 7; query 1: the update returns it.
      const { db, chains } = await build(
        [{ ownerId: 7, externalSystemId: 1, externalId: 'bounty-1' }],
        [{ ...fakeBounty, announcementMessageId: '123' }],
      );

      const result = await service.upsert({
        announcementMessageId: '123',
        externalIds,
      });

      expect(result.created).toBe(false);
      expect(db.update).toHaveBeenCalledWith(bounties);
      expect(firstCallArg(chains[1].set)).toEqual({
        announcementMessageId: '123',
      });
    });

    it('passes a null announcement message id through so the overlay can clear it', async () => {
      const { chains } = await build(
        [{ ownerId: 7, externalSystemId: 1, externalId: 'bounty-1' }],
        [fakeBounty],
      );

      await service.upsert({ announcementMessageId: null, externalIds });

      expect(firstCallArg(chains[1].set)).toEqual({
        announcementMessageId: null,
      });
    });

    it('writes the whole settlement group when an outcome is supplied', async () => {
      const settledAt = new Date('2026-03-01T12:00:00Z');
      const { chains } = await build(
        [{ ownerId: 7, externalSystemId: 1, externalId: 'bounty-1' }],
        [fakeBounty],
      );

      await service.upsert({
        outcome: 'claimed',
        settledAt,
        claimingTeamEraId: 4,
        externalIds,
      });

      expect(firstCallArg(chains[1].set)).toEqual({
        outcome: 'claimed',
        settledAt,
        claimingTeamEraId: 4,
        claimingPlayerId: null,
        claimingMatchId: null,
      });
    });

    it('rejects an inconsistent settlement before touching the database', async () => {
      const { chains } = await build();

      await expect(
        service.upsert({
          outcome: 'claimed',
          settledAt: new Date('2026-03-01T12:00:00Z'),
          externalIds,
        }),
      ).rejects.toThrow(BountySettlementError);
      expect(chains).toHaveLength(0);
    });

    it('throws BountyUpsertConflictError when external ids name different bounties', async () => {
      const { db } = await build([
        { ownerId: 1, externalSystemId: 1, externalId: 'bounty-1' },
        { ownerId: 2, externalSystemId: 1, externalId: 'bounty-2' },
      ]);

      await expect(
        service.upsert({
          ...newBounty,
          externalIds: [
            ...externalIds,
            { externalSystemId: 1, externalId: 'bounty-2' },
          ],
        }),
      ).rejects.toThrow(BountyUpsertConflictError);
      expect(db.insert).not.toHaveBeenCalled();
      expect(db.update).not.toHaveBeenCalled();
    });

    it('rejects creating a bounty without its required fields', async () => {
      await build([]);

      await expect(
        service.upsert({ amount: 100, externalIds }),
      ).rejects.toThrow(MissingRequiredFieldError);
    });
  });

  describe('resolveBatch', () => {
    it('answers each pair with the bounty id that declares it', async () => {
      await build([
        { ownerId: 7, externalSystemId: 1, externalId: 'bounty-1' },
      ]);

      await expect(
        service.resolveBatch([
          { externalSystemId: 1, externalId: 'bounty-1' },
          { externalSystemId: 1, externalId: 'ghost' },
        ]),
      ).resolves.toEqual([{ found: true, id: 7 }, { found: false }]);
    });
  });

  describe('resolve', () => {
    it('reports not found rather than throwing', async () => {
      await build([]);

      await expect(
        service.resolve({ externalSystemId: 1, externalId: 'ghost' }),
      ).resolves.toEqual({ found: false });
    });
  });
});
