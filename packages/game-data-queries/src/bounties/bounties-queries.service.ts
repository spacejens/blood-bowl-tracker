import type { Db } from '@blood-bowl-tracker/db';
import { asc, bounties, DB, eq } from '@blood-bowl-tracker/db';
import type { BountyOutcome } from '@blood-bowl-tracker/domain-enums';
import { Inject, Injectable } from '@nestjs/common';

/** One bounty as the bot reads it: every stored column but the history ones. */
export type BountyDetail = {
  id: number;
  playerId: number;
  payingTeamEraId: number;
  amount: number;
  reason: string;
  outcome: BountyOutcome;
  settledAt: Date | null;
  claimingTeamEraId: number | null;
  claimingPlayerId: number | null;
  claimingMatchId: number | null;
  announcementMessageId: string | null;
  createdAt: Date;
};

const BOUNTY_DETAIL_COLUMNS = {
  id: bounties.id,
  playerId: bounties.playerId,
  payingTeamEraId: bounties.payingTeamEraId,
  amount: bounties.amount,
  reason: bounties.reason,
  outcome: bounties.outcome,
  settledAt: bounties.settledAt,
  claimingTeamEraId: bounties.claimingTeamEraId,
  claimingPlayerId: bounties.claimingPlayerId,
  claimingMatchId: bounties.claimingMatchId,
  announcementMessageId: bounties.announcementMessageId,
  createdAt: bounties.createdAt,
};

/**
 * Read-only bounty lookups for the Discord bot. Storing bounties is
 * `BountiesService` in packages/game-data.
 */
@Injectable()
export class BountiesQueriesService {
  constructor(@Inject(DB) private readonly db: Db) {}

  async findById(id: number): Promise<BountyDetail | undefined> {
    const rows = await this.db
      .select(BOUNTY_DETAIL_COLUMNS)
      .from(bounties)
      .where(eq(bounties.id, id));
    return rows[0];
  }

  /**
   * Every bounty ever put on one player, active and settled alike, oldest
   * first (id breaks ties between bounties created in the same instant).
   */
  findByPlayer(playerId: number): Promise<BountyDetail[]> {
    return this.db
      .select(BOUNTY_DETAIL_COLUMNS)
      .from(bounties)
      .where(eq(bounties.playerId, playerId))
      .orderBy(asc(bounties.createdAt), asc(bounties.id));
  }
}
