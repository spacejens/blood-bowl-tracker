import {
  BountySettlementError,
  BountyUpsertConflictError,
} from '@blood-bowl-tracker/game-data';
import { call } from '@orpc/server';
import { beforeEach, describe, expect, it } from 'vitest';

import { createRouterHarness } from './rpc-router-factory.test-helpers';

/**
 * Pins the bounties block's procedure / service / conflict-error wiring end to
 * end; see rpc-router-factory-builders.service.spec.ts for why each entity
 * needs its own coverage.
 */
describe('bounties routes', () => {
  const bounty = {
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
  const response = {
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
  const externalId = { externalSystemId: 1, externalId: 'bounty-1' };
  const input = {
    playerId: 2,
    payingTeamEraId: 3,
    amount: 50000,
    reason: 'Killed our thrower',
    externalIds: [externalId],
  };

  let harness: Awaited<ReturnType<typeof createRouterHarness>>;

  beforeEach(async () => {
    harness = await createRouterHarness();
  });

  it('bounties.upsert returns the flat entity with a created flag', async () => {
    const { router, mocks } = harness;
    mocks.bountiesService.upsert.mockResolvedValue({ bounty, created: true });

    await expect(call(router.bounties.upsert, input)).resolves.toEqual({
      ...response,
      created: true,
    });
    expect(mocks.bountiesService.upsert).toHaveBeenCalledWith(input);
  });

  it('bounties.upsert maps BountyUpsertConflictError to CONFLICT', async () => {
    const { router, mocks } = harness;
    mocks.bountiesService.upsert.mockRejectedValue(
      new BountyUpsertConflictError('matched bounties 1, 2'),
    );

    await expect(call(router.bounties.upsert, input)).rejects.toMatchObject({
      code: 'CONFLICT',
      message: 'matched bounties 1, 2',
    });
  });

  it('bounties.upsert maps BountySettlementError to BAD_REQUEST', async () => {
    const { router, mocks } = harness;
    mocks.bountiesService.upsert.mockRejectedValue(
      new BountySettlementError('A claimed bounty needs claimingTeamEraId'),
    );

    await expect(call(router.bounties.upsert, input)).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: 'A claimed bounty needs claimingTeamEraId',
    });
  });

  it('bounties.upsertBatch reports a settlement error as that item failing', async () => {
    const { router, mocks } = harness;
    mocks.bountiesService.upsert
      .mockRejectedValueOnce(new BountySettlementError('bad settlement'))
      .mockResolvedValueOnce({ bounty, created: false });

    await expect(
      call(router.bounties.upsertBatch, [input, input]),
    ).resolves.toEqual([
      { success: false, error: 'bad settlement' },
      { ...response, success: true, created: false },
    ]);
  });

  it('bounties.resolve answers from BountiesService', async () => {
    const { router, mocks } = harness;
    mocks.bountiesService.resolve.mockResolvedValue({ found: true, id: 7 });

    await expect(call(router.bounties.resolve, externalId)).resolves.toEqual({
      found: true,
      id: 7,
    });
    expect(mocks.bountiesService.resolve).toHaveBeenCalledWith(externalId);
  });

  it('bounties.resolveBatch answers index-aligned', async () => {
    const { router, mocks } = harness;
    mocks.bountiesService.resolveBatch.mockResolvedValue([
      { found: true, id: 7 },
      { found: false },
    ]);

    await expect(
      call(router.bounties.resolveBatch, [
        externalId,
        { externalSystemId: 1, externalId: 'ghost' },
      ]),
    ).resolves.toEqual([{ found: true, id: 7 }, { found: false }]);
  });
});
