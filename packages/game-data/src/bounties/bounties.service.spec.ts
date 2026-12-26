import type { Db } from '@blood-bowl-tracker/db';
import { bounties, bountyExternalIds, DB } from '@blood-bowl-tracker/db';
import type { QueryChain } from '@blood-bowl-tracker/db/test-helpers';
import {
  extractAllFilterValues,
  firstCallArg,
  mockDb,
} from '@blood-bowl-tracker/db/test-helpers';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { MissingRequiredFieldError } from '../shared/missing-required-field-error';
import { BountiesService, BountyUpsertConflictError } from './bounties.service';
import { BountyNotActiveError } from './bounty-not-active-error';
import { BountyNotFoundError } from './bounty-not-found-error';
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
  settlementMessageId: null,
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
      expect(firstCallArg(defined(chains[1]).values)).toEqual({
        playerId: 2,
        payingTeamEraId: 3,
        amount: 50000,
        reason: 'Killed our thrower',
      });
      expect(firstCallArg(defined(chains[2]).values)).toEqual([
        { bountyId: 7, externalSystemId: 1, externalId: 'bounty-1' },
      ]);
    });

    it('creates a bounty with no paying team when the payload says it is unknown', async () => {
      const payerless = { ...fakeBounty, payingTeamEraId: null };
      const { chains } = await build([], [payerless], []);

      await expect(
        service.upsert({ ...newBounty, payingTeamEraId: null }),
      ).resolves.toEqual({ bounty: payerless, created: true });
      expect(firstCallArg(defined(chains[1]).values)).toEqual({
        playerId: 2,
        payingTeamEraId: null,
        amount: 50000,
        reason: 'Killed our thrower',
      });
    });

    it('creates a bounty that omits its paying team rather than reporting it missing', async () => {
      const { db, chains } = await build([], [fakeBounty], []);

      const withoutPayer = {
        playerId: newBounty.playerId,
        amount: newBounty.amount,
        reason: newBounty.reason,
        externalIds: newBounty.externalIds,
      };
      await service.upsert(withoutPayer);

      expect(db.insert).toHaveBeenCalledWith(bounties);
      const inserted = firstCallArg(defined(chains[1]).values) as {
        payingTeamEraId?: number | null;
      };
      expect(inserted.payingTeamEraId ?? null).toBeNull();
      expect(inserted).toMatchObject({
        playerId: newBounty.playerId,
        amount: newBounty.amount,
        reason: newBounty.reason,
      });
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

      expect(firstCallArg(defined(chains[2]).values)).toEqual([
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
      expect(firstCallArg(defined(chains[1]).set)).toEqual({
        announcementMessageId: '123',
      });
    });

    it('passes a null announcement message id through so the overlay can clear it', async () => {
      const { chains } = await build(
        [{ ownerId: 7, externalSystemId: 1, externalId: 'bounty-1' }],
        [fakeBounty],
      );

      await service.upsert({ announcementMessageId: null, externalIds });

      expect(firstCallArg(defined(chains[1]).set)).toEqual({
        announcementMessageId: null,
      });
    });

    it('writes the settlement group when an outcome is supplied, leaving an omitted killer of a claim alone', async () => {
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

      const set = firstCallArg(defined(chains[1]).set);
      expect(set).toEqual({
        outcome: 'claimed',
        settledAt,
        claimingTeamEraId: 4,
        claimingMatchId: null,
      });
      expect(set).not.toHaveProperty('claimingPlayerId');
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

  describe('create', () => {
    it('inserts the bounty without any external id and returns it', async () => {
      const { db, chains } = await build([fakeBounty]);

      await expect(
        service.create({
          playerId: 2,
          payingTeamEraId: 3,
          amount: 50000,
          reason: 'Killed our thrower',
        }),
      ).resolves.toEqual(fakeBounty);
      expect(chains).toHaveLength(1);
      expect(db.insert).toHaveBeenCalledWith(bounties);
      expect(db.insert).not.toHaveBeenCalledWith(bountyExternalIds);
      expect(firstCallArg(defined(chains[0]).values)).toEqual({
        playerId: 2,
        payingTeamEraId: 3,
        amount: 50000,
        reason: 'Killed our thrower',
      });
    });

    it('throws when the insert returns no row', async () => {
      await build([]);

      await expect(
        service.create({
          playerId: 2,
          payingTeamEraId: 3,
          amount: 50000,
          reason: 'Killed our thrower',
        }),
      ).rejects.toThrow('Insert into bounties did not return a row.');
    });
  });

  describe('updateDetails', () => {
    it('updates only the supplied fields of an active bounty', async () => {
      const updated = { ...fakeBounty, amount: 75000 };
      const { db, chains } = await build([updated]);

      await expect(service.updateDetails(7, { amount: 75000 })).resolves.toBe(
        updated,
      );
      expect(db.update).toHaveBeenCalledWith(bounties);
      expect(firstCallArg(defined(chains[0]).set)).toEqual({ amount: 75000 });
      expect(
        extractAllFilterValues(firstCallArg(defined(chains[0]).where)),
      ).toEqual(expect.arrayContaining([7, 'active']));
    });

    it('updates the reason alone', async () => {
      const { chains } = await build([{ ...fakeBounty, reason: 'New' }]);

      await service.updateDetails(7, { reason: 'New' });

      expect(firstCallArg(defined(chains[0]).set)).toEqual({ reason: 'New' });
    });

    it('throws BountyNotFoundError when no bounty has that id', async () => {
      // query 0: the guarded update matches nothing; query 1: no such row.
      await build([], []);

      await expect(service.updateDetails(99, { amount: 1 })).rejects.toThrow(
        BountyNotFoundError,
      );
    });

    it('throws BountyNotActiveError when the bounty is settled', async () => {
      await build([], [{ id: 7 }]);

      await expect(service.updateDetails(7, { amount: 1 })).rejects.toThrow(
        BountyNotActiveError,
      );
    });
  });

  describe('remove', () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    it('marks an active bounty removed, settled now', async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-12-11T10:00:00Z'));
      const removed = {
        ...fakeBounty,
        outcome: 'removed' as const,
        settledAt: new Date('2026-12-11T10:00:00Z'),
      };
      const { chains } = await build([removed]);

      await expect(service.remove(7)).resolves.toBe(removed);
      expect(firstCallArg(defined(chains[0]).set)).toEqual({
        outcome: 'removed',
        settledAt: new Date('2026-12-11T10:00:00Z'),
      });
      expect(
        extractAllFilterValues(firstCallArg(defined(chains[0]).where)),
      ).toEqual(expect.arrayContaining([7, 'active']));
    });

    it('throws BountyNotFoundError when no bounty has that id', async () => {
      await build([], []);

      await expect(service.remove(99)).rejects.toThrow(BountyNotFoundError);
    });

    it('throws BountyNotActiveError when the bounty is already settled', async () => {
      await build([], [{ id: 7 }]);

      await expect(service.remove(7)).rejects.toThrow(BountyNotActiveError);
    });
  });

  describe('setAnnouncementMessageId', () => {
    it("stores the message id on the player's active bounties", async () => {
      const { db, chains } = await build([{ id: 7 }]);

      await service.setAnnouncementMessageId(2, '111');

      expect(db.update).toHaveBeenCalledWith(bounties);
      expect(firstCallArg(defined(chains[0]).set)).toEqual({
        announcementMessageId: '111',
      });
      expect(
        extractAllFilterValues(firstCallArg(defined(chains[0]).where)),
      ).toEqual(expect.arrayContaining([2, 'active']));
    });

    it('fails when the player has no active bounty to carry the message id', async () => {
      await build([]);

      await expect(service.setAnnouncementMessageId(2, '111')).rejects.toThrow(
        'No active bounty of player 2 can store announcement 111',
      );
    });
  });

  describe('clearAnnouncementMessageId', () => {
    it("clears the message id from the player's bounties that hold it", async () => {
      const { db, chains } = await build([]);

      await service.clearAnnouncementMessageId(2, '111');

      expect(db.update).toHaveBeenCalledWith(bounties);
      expect(firstCallArg(defined(chains[0]).set)).toEqual({
        announcementMessageId: null,
      });
      const filters = extractAllFilterValues(
        firstCallArg(defined(chains[0]).where),
      );
      expect(filters).toEqual(expect.arrayContaining([2, '111']));
      expect(filters).not.toContain('active');
    });
  });

  describe('settleForPlayer', () => {
    const settledAt = new Date('2026-02-01T10:00:00Z');
    const claim = { teamEraId: 5, playerId: 6, matchId: 8 };

    it('settles the player bounties with one of the listed outcomes', async () => {
      const settled = { ...fakeBounty, outcome: 'escaped_retired' as const };
      const { db, chains } = await build([settled]);

      await expect(
        service.settleForPlayer({
          playerId: 2,
          from: ['active', 'killed'],
          outcome: 'escaped_retired',
          claim: undefined,
          settledAt,
        }),
      ).resolves.toEqual([settled]);

      expect(chains).toHaveLength(1);
      expect(db.update).toHaveBeenCalledWith(bounties);
      expect(firstCallArg(defined(chains[0]).set)).toEqual({
        outcome: 'escaped_retired',
        settledAt,
        claimingTeamEraId: null,
        claimingPlayerId: null,
        claimingMatchId: null,
      });
      expect(
        extractAllFilterValues(firstCallArg(defined(chains[0]).where)),
      ).toEqual(expect.arrayContaining([2, 'active', 'killed']));
    });

    it('writes the claim columns of a claimed settlement', async () => {
      const { chains } = await build([fakeBounty]);

      await service.settleForPlayer({
        playerId: 2,
        from: ['active'],
        outcome: 'claimed',
        claim,
        settledAt,
      });

      expect(firstCallArg(defined(chains[0]).set)).toEqual({
        outcome: 'claimed',
        settledAt,
        claimingTeamEraId: 5,
        claimingPlayerId: 6,
        claimingMatchId: 8,
      });
    });

    it('writes null for a claim without player or match', async () => {
      const { chains } = await build([fakeBounty]);

      await service.settleForPlayer({
        playerId: 2,
        from: ['active'],
        outcome: 'claimed',
        claim: { teamEraId: 5, playerId: null, matchId: undefined },
        settledAt,
      });

      expect(firstCallArg(defined(chains[0]).set)).toEqual({
        outcome: 'claimed',
        settledAt,
        claimingTeamEraId: 5,
        claimingPlayerId: null,
        claimingMatchId: null,
      });
    });

    it('rejects a claimed settlement without a claim before querying', async () => {
      const { db } = await build();

      await expect(
        service.settleForPlayer({
          playerId: 2,
          from: ['active'],
          outcome: 'claimed',
          claim: undefined,
          settledAt,
        }),
      ).rejects.toThrow(BountySettlementError);
      expect(db.update).not.toHaveBeenCalled();
    });

    it('rejects a claim on an outcome that is not claimed before querying', async () => {
      const { db } = await build();

      await expect(
        service.settleForPlayer({
          playerId: 2,
          from: ['active'],
          outcome: 'killed',
          claim,
          settledAt,
        }),
      ).rejects.toThrow(BountySettlementError);
      expect(db.update).not.toHaveBeenCalled();
    });

    it('settles nothing and does not query when no outcome is listed', async () => {
      const { db } = await build();

      await expect(
        service.settleForPlayer({
          playerId: 2,
          from: [],
          outcome: 'killed',
          claim: undefined,
          settledAt,
        }),
      ).resolves.toEqual([]);
      expect(db.update).not.toHaveBeenCalled();
    });
  });

  describe('setSettlementMessageId', () => {
    it('stores the message id on every listed bounty', async () => {
      const { db, chains } = await build([]);

      await service.setSettlementMessageId([1, 2], 'm');

      expect(db.update).toHaveBeenCalledWith(bounties);
      expect(firstCallArg(defined(chains[0]).set)).toEqual({
        settlementMessageId: 'm',
      });
      expect(
        extractAllFilterValues(firstCallArg(defined(chains[0]).where)),
      ).toEqual(expect.arrayContaining([1, 2]));
    });

    it('does not query when no bounty is listed', async () => {
      const { db } = await build();

      await service.setSettlementMessageId([], 'm');

      expect(db.update).not.toHaveBeenCalled();
    });
  });
});
