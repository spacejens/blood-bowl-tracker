import { describe, expect, it } from 'vitest';

import { BountySchema, UpsertBountySchema } from './bounty';

const externalIds = [{ externalSystemId: 1, externalId: 'bounty-1' }];

describe('BountySchema', () => {
  const row = {
    id: 1,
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
    createdAt: '2026-01-01T00:00:00.000Z',
  };

  it('accepts a bounty with no paying team', () => {
    expect(BountySchema.parse({ ...row, payingTeamEraId: null })).toMatchObject(
      { payingTeamEraId: null },
    );
  });

  it('accepts an active bounty and coerces createdAt', () => {
    const parsed = BountySchema.parse(row);
    expect(parsed.outcome).toBe('active');
    expect(parsed.createdAt).toBeInstanceOf(Date);
    expect(parsed.settledAt).toBeNull();
  });

  it('accepts a claimed bounty and coerces settledAt', () => {
    const parsed = BountySchema.parse({
      ...row,
      outcome: 'claimed',
      settledAt: '2026-02-01T00:00:00.000Z',
      claimingTeamEraId: 4,
      announcementMessageId: '1234567890123456789',
    });
    expect(parsed.settledAt).toBeInstanceOf(Date);
    expect(parsed.claimingTeamEraId).toBe(4);
  });

  it('rejects an unknown outcome', () => {
    expect(BountySchema.safeParse({ ...row, outcome: 'paid' }).success).toBe(
      false,
    );
  });
});

describe('UpsertBountySchema', () => {
  it('accepts a new bounty with an explicit null paying team', () => {
    const parsed = UpsertBountySchema.parse({
      playerId: 2,
      payingTeamEraId: null,
      amount: 50000,
      reason: '...',
      externalIds,
    });
    expect(parsed.payingTeamEraId).toBeNull();
  });

  it('accepts a full new bounty', () => {
    expect(
      UpsertBountySchema.safeParse({
        playerId: 2,
        payingTeamEraId: 3,
        amount: 50000,
        reason: 'Killed our thrower',
        externalIds,
      }).success,
    ).toBe(true);
  });

  it('accepts an overlay that names only the external ids', () => {
    expect(UpsertBountySchema.safeParse({ externalIds }).success).toBe(true);
  });

  it('requires at least one external id', () => {
    expect(
      UpsertBountySchema.safeParse({ amount: 1, externalIds: [] }).success,
    ).toBe(false);
  });

  it.each([0, -100, 1.5])('rejects amount %s', (amount) => {
    expect(UpsertBountySchema.safeParse({ amount, externalIds }).success).toBe(
      false,
    );
  });

  it('rejects an empty reason', () => {
    expect(
      UpsertBountySchema.safeParse({ reason: '', externalIds }).success,
    ).toBe(false);
  });

  it('rejects an empty announcement message id', () => {
    expect(
      UpsertBountySchema.safeParse({ announcementMessageId: '', externalIds })
        .success,
    ).toBe(false);
  });

  it('accepts an explicit null announcement message id', () => {
    const parsed = UpsertBountySchema.parse({
      announcementMessageId: null,
      externalIds,
    });
    expect(parsed.announcementMessageId).toBeNull();
  });

  it('coerces settledAt and keeps explicit nulls', () => {
    const parsed = UpsertBountySchema.parse({
      outcome: 'claimed',
      settledAt: '2026-02-01T00:00:00.000Z',
      claimingTeamEraId: 4,
      claimingPlayerId: null,
      externalIds,
    });
    expect(parsed.settledAt).toBeInstanceOf(Date);
    expect(parsed.claimingPlayerId).toBeNull();
    expect(parsed.claimingMatchId).toBeUndefined();
  });

  it('leaves an omitted claimingPlayerId absent, not null', () => {
    const parsed = UpsertBountySchema.parse({
      outcome: 'claimed',
      settledAt: '2026-02-01T00:00:00.000Z',
      claimingTeamEraId: 4,
      externalIds,
    });
    expect(parsed).not.toHaveProperty('claimingPlayerId');
  });
});
