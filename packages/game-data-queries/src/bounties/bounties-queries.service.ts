import type { Bounty } from '@blood-bowl-tracker/api-contract';
import type { Db } from '@blood-bowl-tracker/db';
import {
  and,
  asc,
  bounties,
  DB,
  desc,
  eq,
  ilike,
  isNotNull,
  players,
  teamEras,
  teams,
} from '@blood-bowl-tracker/db';
import type { BountyOutcome } from '@blood-bowl-tracker/domain-enums';
import { Inject, Injectable } from '@nestjs/common';

import { LikePatternService } from '../shared/like-pattern.service';

/** One bounty as the bot reads it: every stored column but the history ones. */
export type BountyDetail = Bounty;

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
 * One bounty with the names an admin recognises it by: its player and the
 * team paying it. What the bounty admin commands offer and confirm.
 */
export interface LabelledBounty {
  id: number;
  playerId: number;
  playerName: string;
  payingTeamName: string;
  amount: number;
  reason: string;
  outcome: BountyOutcome;
}

const LABELLED_BOUNTY_COLUMNS = {
  id: bounties.id,
  playerId: bounties.playerId,
  playerName: players.name,
  payingTeamName: teams.name,
  amount: bounties.amount,
  reason: bounties.reason,
  outcome: bounties.outcome,
};

/**
 * One active bounty as the bounties-channel announcement shows it: what it
 * is worth, why, and the team paying it, whose id the announcement links to.
 */
export interface ActivePlayerBounty {
  id: number;
  amount: number;
  reason: string;
  payingTeamId: number;
  payingTeamName: string;
}

/**
 * Read-only bounty lookups for the Discord bot. Storing bounties is
 * `BountiesService` in packages/game-data.
 */
@Injectable()
export class BountiesQueriesService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly likePattern: LikePatternService,
  ) {}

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

  /**
   * The player's active bounties with the team paying each, oldest first
   * (id breaks ties between bounties created in the same instant).
   */
  findActiveByPlayer(playerId: number): Promise<ActivePlayerBounty[]> {
    return this.db
      .select({
        id: bounties.id,
        amount: bounties.amount,
        reason: bounties.reason,
        payingTeamId: teams.id,
        payingTeamName: teams.name,
      })
      .from(bounties)
      .innerJoin(teamEras, eq(teamEras.id, bounties.payingTeamEraId))
      .innerJoin(teams, eq(teams.id, teamEras.teamId))
      .where(
        and(eq(bounties.playerId, playerId), eq(bounties.outcome, 'active')),
      )
      .orderBy(asc(bounties.createdAt), asc(bounties.id));
  }

  /**
   * The id of the player's announcement message in the bounties channel:
   * the one held by their most recent bounty that holds any, which may be
   * settled when the last active bounty was just removed. Only the live
   * announcement's id is ever left on a player's bounties, so any row
   * holding one would do; the most recent is read for a stable answer.
   */
  async findAnnouncementMessageId(
    playerId: number,
  ): Promise<string | undefined> {
    const rows = await this.db
      .select({ announcementMessageId: bounties.announcementMessageId })
      .from(bounties)
      .where(
        and(
          eq(bounties.playerId, playerId),
          isNotNull(bounties.announcementMessageId),
        ),
      )
      .orderBy(desc(bounties.id))
      .limit(1);
    return rows[0]?.announcementMessageId ?? undefined;
  }

  /**
   * Active bounties whose player's name starts with `prefix` (case-insensitive),
   * backing the bounty admin commands' autocomplete: settled bounties cannot
   * be edited or removed, so they are never offered.
   */
  searchActiveByPlayerNamePrefix(
    prefix: string,
    limit: number,
  ): Promise<LabelledBounty[]> {
    return this.db
      .select(LABELLED_BOUNTY_COLUMNS)
      .from(bounties)
      .innerJoin(players, eq(players.id, bounties.playerId))
      .innerJoin(teamEras, eq(teamEras.id, bounties.payingTeamEraId))
      .innerJoin(teams, eq(teams.id, teamEras.teamId))
      .where(
        and(
          eq(bounties.outcome, 'active'),
          ilike(players.name, `${this.likePattern.escape(prefix)}%`),
        ),
      )
      .orderBy(asc(players.name), asc(bounties.id))
      .limit(limit);
  }

  async findLabelledById(id: number): Promise<LabelledBounty | undefined> {
    const rows = await this.db
      .select(LABELLED_BOUNTY_COLUMNS)
      .from(bounties)
      .innerJoin(players, eq(players.id, bounties.playerId))
      .innerJoin(teamEras, eq(teamEras.id, bounties.payingTeamEraId))
      .innerJoin(teams, eq(teams.id, teamEras.teamId))
      .where(eq(bounties.id, id));
    return rows[0];
  }

  /**
   * The id of one team's team era in one era, which is what pays a bounty
   * on a player of that era; `undefined` when the team did not play then.
   */
  async findTeamEraId(key: {
    teamId: number;
    eraId: number;
  }): Promise<number | undefined> {
    const rows = await this.db
      .select({ id: teamEras.id })
      .from(teamEras)
      .where(
        and(eq(teamEras.teamId, key.teamId), eq(teamEras.eraId, key.eraId)),
      );
    return rows[0]?.id;
  }
}
