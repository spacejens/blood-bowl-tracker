import type { UpsertBounty } from '@blood-bowl-tracker/api-contract';
import type { BountyOutcome } from '@blood-bowl-tracker/domain-enums';
import { Injectable } from '@nestjs/common';

import { BountySettlementError } from './bounty-settlement-error';

export type BountySettlementInput = Pick<
  UpsertBounty,
  | 'outcome'
  | 'settledAt'
  | 'claimingTeamEraId'
  | 'claimingPlayerId'
  | 'claimingMatchId'
>;

/**
 * The settlement columns one upsert writes: none of them, or all five except
 * that a claimed settlement may leave `claimingPlayerId` out (see `resolve`).
 */
export type BountySettlementValues =
  | Record<string, never>
  | {
      outcome: BountyOutcome;
      settledAt: Date | null;
      claimingTeamEraId: number | null;
      claimingPlayerId?: number | null;
      claimingMatchId: number | null;
    };

/**
 * Decides which settlement columns a bounty upsert writes, and rejects a
 * settlement that does not fit its outcome.
 *
 * The settlement is written as one group so its rules can be checked on the
 * payload alone, without reading the stored row: supplying the outcome writes
 * every settlement column (an omitted one as null, which is how re-settling a
 * claimed bounty as escaped clears its claim), and omitting it leaves all of
 * them alone. The one exception is the killer of a claimed bounty: an omitted
 * `claimingPlayerId` on a `claimed` settlement is not written, so a caller
 * that knows a killer exists but cannot name them (an import whose player
 * lookup failed) keeps a killer stored earlier; an explicit null clears it.
 * The database's check constraints on `bounties` enforce the same rules;
 * checking here first gives the caller a message naming the problem.
 */
@Injectable()
export class BountySettlementService {
  resolve(data: BountySettlementInput): BountySettlementValues {
    if (data.outcome === undefined) {
      this.assertNoSettlementFields(data);
      return {};
    }
    const values = {
      outcome: data.outcome,
      settledAt: data.settledAt ?? null,
      claimingTeamEraId: data.claimingTeamEraId ?? null,
      claimingPlayerId: data.claimingPlayerId ?? null,
      claimingMatchId: data.claimingMatchId ?? null,
    };
    this.assertSettledAtFitsOutcome(values);
    this.assertClaimFitsOutcome(values);
    if (values.outcome === 'claimed' && data.claimingPlayerId === undefined) {
      return {
        outcome: values.outcome,
        settledAt: values.settledAt,
        claimingTeamEraId: values.claimingTeamEraId,
        claimingMatchId: values.claimingMatchId,
      };
    }
    return values;
  }

  private assertNoSettlementFields(data: BountySettlementInput): void {
    const supplied = [
      data.settledAt,
      data.claimingTeamEraId,
      data.claimingPlayerId,
      data.claimingMatchId,
    ].some((value) => value !== undefined);
    if (supplied) {
      throw new BountySettlementError(
        "A bounty's settledAt and claiming fields can only be written together with its outcome",
      );
    }
  }

  private assertSettledAtFitsOutcome(values: {
    outcome: BountyOutcome;
    settledAt: Date | null;
  }): void {
    if (values.outcome === 'active' && values.settledAt !== null) {
      throw new BountySettlementError('An active bounty cannot have settledAt');
    }
    if (values.outcome !== 'active' && values.settledAt === null) {
      throw new BountySettlementError(
        `A bounty with outcome '${values.outcome}' needs settledAt`,
      );
    }
  }

  private assertClaimFitsOutcome(values: {
    outcome: BountyOutcome;
    claimingTeamEraId: number | null;
    claimingPlayerId: number | null;
    claimingMatchId: number | null;
  }): void {
    if (values.outcome === 'claimed') {
      if (values.claimingTeamEraId === null) {
        throw new BountySettlementError(
          'A claimed bounty needs claimingTeamEraId',
        );
      }
      return;
    }
    const claims =
      values.claimingTeamEraId !== null ||
      values.claimingPlayerId !== null ||
      values.claimingMatchId !== null;
    if (claims) {
      throw new BountySettlementError(
        `Only a claimed bounty can name a claiming team era, player or match, but outcome is '${values.outcome}'`,
      );
    }
  }
}
