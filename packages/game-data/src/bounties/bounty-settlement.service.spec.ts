import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { BountySettlementService } from './bounty-settlement.service';
import { BountySettlementError } from './bounty-settlement-error';

const settledAt = new Date('2026-03-01T12:00:00Z');

describe('BountySettlementService', () => {
  let service: BountySettlementService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [BountySettlementService],
    }).compile();
    service = moduleRef.get(BountySettlementService);
  });

  describe('without an outcome', () => {
    it('writes nothing about the settlement', () => {
      expect(service.resolve({})).toEqual({});
    });

    it.each([
      ['settledAt', { settledAt: settledAt }],
      ['settledAt', { settledAt: null }],
      ['claimingTeamEraId', { claimingTeamEraId: 4 }],
      ['claimingPlayerId', { claimingPlayerId: 5 }],
      ['claimingMatchId', { claimingMatchId: null }],
    ])('rejects %s supplied on its own', (_, data) => {
      expect(() => service.resolve(data)).toThrow(BountySettlementError);
    });
  });

  describe('active', () => {
    it('clears every settlement column', () => {
      expect(service.resolve({ outcome: 'active' })).toEqual({
        outcome: 'active',
        settledAt: null,
        claimingTeamEraId: null,
        claimingPlayerId: null,
        claimingMatchId: null,
      });
    });

    it('accepts explicit nulls', () => {
      expect(
        service.resolve({ outcome: 'active', settledAt: null }).settledAt,
      ).toBeNull();
    });

    it('rejects a settlement time', () => {
      expect(() => service.resolve({ outcome: 'active', settledAt })).toThrow(
        new BountySettlementError('An active bounty cannot have settledAt'),
      );
    });

    it('rejects a claiming id', () => {
      expect(() =>
        service.resolve({ outcome: 'active', claimingTeamEraId: 4 }),
      ).toThrow(
        new BountySettlementError(
          "Only a claimed bounty can name a claiming team era, player or match, but outcome is 'active'",
        ),
      );
    });
  });

  describe('claimed', () => {
    it('writes the claim, nulling an omitted match and leaving an omitted killer out', () => {
      expect(
        service.resolve({
          outcome: 'claimed',
          settledAt,
          claimingTeamEraId: 4,
        }),
      ).toEqual({
        outcome: 'claimed',
        settledAt,
        claimingTeamEraId: 4,
        claimingMatchId: null,
      });
    });

    it('does not carry a claimingPlayerId key when the claim omits the killer', () => {
      expect(
        service.resolve({
          outcome: 'claimed',
          settledAt,
          claimingTeamEraId: 4,
        }),
      ).not.toHaveProperty('claimingPlayerId');
    });

    it('clears the killer when the claim names it as null', () => {
      expect(
        service.resolve({
          outcome: 'claimed',
          settledAt,
          claimingTeamEraId: 4,
          claimingPlayerId: null,
          claimingMatchId: 9,
        }),
      ).toEqual({
        outcome: 'claimed',
        settledAt,
        claimingTeamEraId: 4,
        claimingPlayerId: null,
        claimingMatchId: 9,
      });
    });

    it('writes the killer the claim names', () => {
      expect(
        service.resolve({
          outcome: 'claimed',
          settledAt,
          claimingTeamEraId: 4,
          claimingPlayerId: 5,
          claimingMatchId: 9,
        }),
      ).toEqual({
        outcome: 'claimed',
        settledAt,
        claimingTeamEraId: 4,
        claimingPlayerId: 5,
        claimingMatchId: 9,
      });
    });

    it('requires a settlement time', () => {
      expect(() =>
        service.resolve({ outcome: 'claimed', claimingTeamEraId: 4 }),
      ).toThrow(
        new BountySettlementError(
          "A bounty with outcome 'claimed' needs settledAt",
        ),
      );
    });

    it('requires a claiming team era', () => {
      expect(() =>
        service.resolve({
          outcome: 'claimed',
          settledAt,
          claimingPlayerId: 5,
        }),
      ).toThrow(
        new BountySettlementError('A claimed bounty needs claimingTeamEraId'),
      );
    });
  });

  describe.each(['killed', 'escaped_retired', 'escaped_era_ended'] as const)(
    '%s',
    (outcome) => {
      it('writes the settlement time and clears the claiming ids', () => {
        expect(service.resolve({ outcome, settledAt })).toEqual({
          outcome,
          settledAt,
          claimingTeamEraId: null,
          claimingPlayerId: null,
          claimingMatchId: null,
        });
      });

      it('writes the killer as null even when the payload omits it', () => {
        expect(service.resolve({ outcome, settledAt })).toHaveProperty(
          'claimingPlayerId',
          null,
        );
      });

      it('requires a settlement time', () => {
        expect(() => service.resolve({ outcome, settledAt: null })).toThrow(
          new BountySettlementError(
            `A bounty with outcome '${outcome}' needs settledAt`,
          ),
        );
      });

      it.each([
        { claimingTeamEraId: 4 },
        { claimingPlayerId: 5 },
        { claimingMatchId: 9 },
      ])('rejects a claiming id %o', (claiming) => {
        expect(() =>
          service.resolve({ outcome, settledAt, ...claiming }),
        ).toThrow(
          new BountySettlementError(
            `Only a claimed bounty can name a claiming team era, player or match, but outcome is '${outcome}'`,
          ),
        );
      });
    },
  );
});
