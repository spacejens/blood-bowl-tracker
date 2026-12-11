import type {
  ExternalId,
  ResolveResult,
  UpsertBounty,
} from '@blood-bowl-tracker/api-contract';
import type { Bounty, Db } from '@blood-bowl-tracker/db';
import { bounties, bountyExternalIds, DB } from '@blood-bowl-tracker/db';
import { Inject, Injectable } from '@nestjs/common';

import { resolveByExternalIds } from '../shared/resolve-by-external-ids';
import { upsertByExternalIds } from '../shared/upsert-by-external-ids';
import { UpsertConflictError } from '../shared/upsert-conflict-error';
import { BountySettlementService } from './bounty-settlement.service';

export class BountyUpsertConflictError extends UpsertConflictError {}

/**
 * Stores bounties, idempotently by external id. It records an outcome it is
 * given and checks that the settlement fits it; working out that a player was
 * killed, retired or outlived their era is not its job.
 */
@Injectable()
export class BountiesService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly settlement: BountySettlementService,
  ) {}

  async upsert(
    data: UpsertBounty,
  ): Promise<{ bounty: Bounty; created: boolean }> {
    const settlementValues = this.settlement.resolve(data);

    // `undefined` means the payload said nothing about that column and
    // upsertByExternalIds strips it; an explicit `null` writes null.
    const { row: bounty, created } = await upsertByExternalIds<
      typeof bounties,
      typeof bountyExternalIds
    >({
      db: this.db,
      entityTable: bounties,
      entityIdColumn: bounties.id,
      values: {
        playerId: data.playerId,
        payingTeamEraId: data.payingTeamEraId,
        amount: data.amount,
        reason: data.reason,
        announcementMessageId: data.announcementMessageId,
        ...settlementValues,
      },
      externalIdTable: bountyExternalIds,
      ownerIdColumn: bountyExternalIds.bountyId,
      externalSystemIdColumn: bountyExternalIds.externalSystemId,
      externalIdColumn: bountyExternalIds.externalId,
      externalIds: this.distinctExternalIds(data.externalIds),
      ConflictErrorClass: BountyUpsertConflictError,
      entityLabelPlural: 'bounties',
      buildExternalIdRow: (bountyId, externalId) => ({
        bountyId,
        ...externalId,
      }),
    });

    return { bounty, created };
  }

  /**
   * A pair listed twice would be inserted twice and violate the unique
   * constraint on (external system, external id), so repeats are dropped.
   */
  private distinctExternalIds(externalIds: ExternalId[]): ExternalId[] {
    const seen = new Set<string>();
    return externalIds.filter((e) => {
      const pair = `${e.externalSystemId}:${e.externalId}`;
      if (seen.has(pair)) {
        return false;
      }
      seen.add(pair);
      return true;
    });
  }

  /** Resolve one external-id pair to the bounty that already declares it. */
  async resolve(externalId: ExternalId): Promise<ResolveResult> {
    const [result] = await this.resolveBatch([externalId]);
    return result;
  }

  resolveBatch(externalIds: readonly ExternalId[]): Promise<ResolveResult[]> {
    return resolveByExternalIds({
      db: this.db,
      externalIdTable: bountyExternalIds,
      ownerIdColumn: bountyExternalIds.bountyId,
      externalSystemIdColumn: bountyExternalIds.externalSystemId,
      externalIdColumn: bountyExternalIds.externalId,
      externalIds,
    });
  }
}
