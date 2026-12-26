import type {
  ExternalId,
  ResolveResult,
  UpsertBounty,
} from '@blood-bowl-tracker/api-contract';
import type { Bounty, Db } from '@blood-bowl-tracker/db';
import {
  and,
  bounties,
  bountyExternalIds,
  DB,
  eq,
  inArray,
} from '@blood-bowl-tracker/db';
import type {
  BountyOutcome,
  SettledBountyOutcome,
} from '@blood-bowl-tracker/domain-enums';
import { Inject, Injectable } from '@nestjs/common';

import { resolveByExternalIds } from '../shared/resolve-by-external-ids';
import { upsertByExternalIds } from '../shared/upsert-by-external-ids';
import { UpsertConflictError } from '../shared/upsert-conflict-error';
import { BountyNotActiveError } from './bounty-not-active-error';
import { BountyNotFoundError } from './bounty-not-found-error';
import { BountySettlementService } from './bounty-settlement.service';

export class BountyUpsertConflictError extends UpsertConflictError {}

/** A bounty an admin records directly: no external id, active. */
export interface NewBounty {
  playerId: number;
  payingTeamEraId: number;
  amount: number;
  reason: string;
}

/** The details an admin can change on an active bounty: at least one. */
export type BountyDetailChanges =
  { amount: number; reason?: string } | { amount?: number; reason: string };

/** The team era, and optionally the player and match, that claimed a bounty. */
export interface BountyClaim {
  teamEraId: number;
  /** Null when the killer is unknown, which clears a stored one. */
  playerId: number | null;
  matchId: number | undefined;
}

/** Settles every bounty of one player that is currently in one of `from`. */
export interface PlayerBountySettlement {
  playerId: number;
  /** Only bounties with one of these outcomes are settled. */
  from: readonly BountyOutcome[];
  outcome: SettledBountyOutcome;
  /** Required exactly when `outcome` is `claimed`. */
  claim: BountyClaim | undefined;
  settledAt: Date;
}

/**
 * Stores bounties, idempotently by external id. An imported bounty may have no
 * paying team (`payingTeamEraId` null); one an admin records through `create`
 * always has one. It records an outcome it is given and checks that the
 * settlement fits it; working out that a player was killed, retired or
 * outlived their era is not its job. It also records bounties an admin enters
 * by hand, which have no external id (`create`), changes or removes an active
 * one (`updateDetails`, `remove`), and keeps the id of the player's
 * announcement message in the bounties channel (`setAnnouncementMessageId`,
 * `clearAnnouncementMessageId`). It settles all of a player's bounties at once
 * (`settleForPlayer`) and keeps the id of the message that announces the
 * settlement (`setSettlementMessageId`).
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

  /**
   * Records a bounty an admin entered by hand. External ids identify data
   * imported from external systems, so such a bounty has none, and it starts
   * active. A plain insert, as history tracking requires.
   */
  async create(data: NewBounty): Promise<Bounty> {
    const inserted = await this.db
      .insert(bounties)
      .values({
        playerId: data.playerId,
        payingTeamEraId: data.payingTeamEraId,
        amount: data.amount,
        reason: data.reason,
      })
      .returning();
    const bounty = inserted.at(0);
    if (bounty === undefined) {
      throw new Error('Insert into bounties did not return a row.');
    }
    return bounty;
  }

  /**
   * Changes the amount and/or reason of an active bounty, leaving everything
   * else alone. The update itself is guarded on the bounty being active, so
   * a bounty settled in the meantime is never changed.
   */
  updateDetails(id: number, changes: BountyDetailChanges): Promise<Bounty> {
    return this.updateActive(id, {
      ...(changes.amount === undefined ? {} : { amount: changes.amount }),
      ...(changes.reason === undefined ? {} : { reason: changes.reason }),
    });
  }

  /**
   * Takes back an active bounty recorded by mistake: it is settled as
   * `removed` now, never deleted, because bounties are history-tracked.
   */
  remove(id: number): Promise<Bounty> {
    return this.updateActive(id, { outcome: 'removed', settledAt: new Date() });
  }

  private async updateActive(
    id: number,
    values: Partial<typeof bounties.$inferInsert>,
  ): Promise<Bounty> {
    const bounty = (
      await this.db
        .update(bounties)
        .set(values)
        .where(and(eq(bounties.id, id), eq(bounties.outcome, 'active')))
        .returning()
    ).at(0);
    if (bounty !== undefined) {
      return bounty;
    }
    const existing = (
      await this.db
        .select({ id: bounties.id })
        .from(bounties)
        .where(eq(bounties.id, id))
    ).at(0);
    if (existing === undefined) {
      throw new BountyNotFoundError(`No bounty has id ${id}`);
    }
    throw new BountyNotActiveError(`Bounty ${id} is no longer active`);
  }

  /**
   * Records the player's announcement message on every active bounty of
   * theirs, which all share one announcement. Fails when the player has no
   * active bounty to carry it (the last one was settled while the message was
   * being posted): the message would then be live with no recorded id, so the
   * caller must learn that it was not stored.
   */
  async setAnnouncementMessageId(
    playerId: number,
    messageId: string,
  ): Promise<void> {
    const updated = await this.db
      .update(bounties)
      .set({ announcementMessageId: messageId })
      .where(
        and(eq(bounties.playerId, playerId), eq(bounties.outcome, 'active')),
      )
      .returning({ id: bounties.id });
    if (updated.length === 0) {
      throw new Error(
        `No active bounty of player ${playerId} can store announcement ${messageId}`,
      );
    }
  }

  /**
   * Forgets a deleted announcement message on every bounty of the player
   * that still holds it, settled ones included, so the only id left on the
   * player's bounties is the one of the announcement that is live.
   */
  async clearAnnouncementMessageId(
    playerId: number,
    messageId: string,
  ): Promise<void> {
    await this.db
      .update(bounties)
      .set({ announcementMessageId: null })
      .where(
        and(
          eq(bounties.playerId, playerId),
          eq(bounties.announcementMessageId, messageId),
        ),
      );
  }

  /**
   * Settles the player's bounties that currently have one of `from`'s
   * outcomes, all at once, and returns them as settled. Idempotent: a bounty
   * already settled this way no longer matches `from` unless the caller lists
   * its outcome there. Callers never list `claimed` or `removed`, so neither
   * is ever changed. The settlement message id is left as it is, so a
   * corrected bounty keeps pointing at the message to replace.
   */
  async settleForPlayer(settlement: PlayerBountySettlement): Promise<Bounty[]> {
    // The claim's killer is passed as given, null included, so the claim's
    // killer is always written and never depends on what the row held before:
    // an omitted one would leave a stored killer alone.
    const values = this.settlement.resolve({
      outcome: settlement.outcome,
      settledAt: settlement.settledAt,
      claimingTeamEraId: settlement.claim?.teamEraId,
      claimingPlayerId: settlement.claim?.playerId,
      claimingMatchId: settlement.claim?.matchId,
    });
    if (settlement.from.length === 0) {
      return [];
    }
    return this.db
      .update(bounties)
      .set(values)
      .where(
        and(
          eq(bounties.playerId, settlement.playerId),
          inArray(bounties.outcome, [...settlement.from]),
        ),
      )
      .returning();
  }

  /** Records the settlement message every listed bounty is announced in. */
  async setSettlementMessageId(
    bountyIds: readonly number[],
    messageId: string,
  ): Promise<void> {
    if (bountyIds.length === 0) {
      return;
    }
    await this.db
      .update(bounties)
      .set({ settlementMessageId: messageId })
      .where(inArray(bounties.id, [...bountyIds]));
  }

  /** Resolve one external-id pair to the bounty that already declares it. */
  async resolve(externalId: ExternalId): Promise<ResolveResult> {
    const results = await this.resolveBatch([externalId]);
    return results.at(0) ?? { found: false };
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
