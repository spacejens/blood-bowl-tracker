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
  inArray,
  isNotNull,
  or,
  players,
  positions,
  teamEras,
  teams,
} from '@blood-bowl-tracker/db';
import type { BountyOutcome } from '@blood-bowl-tracker/domain-enums';
import { SETTLED_BOUNTY_OUTCOMES } from '@blood-bowl-tracker/domain-enums';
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
 * `payingTeamName` is null when the bounty has no known paying team.
 */
export interface LabelledBounty {
  id: number;
  playerId: number;
  playerName: string;
  payingTeamName: string | null;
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
 * Both team fields are null when nobody knows who put the bounty up.
 */
export interface ActivePlayerBounty {
  id: number;
  amount: number;
  reason: string;
  payingTeamId: number | null;
  payingTeamName: string | null;
}

/** One settled bounty as a settlement message shows it. */
export interface SettledPlayerBounty {
  id: number;
  amount: number;
  reason: string;
  payingTeamId: number | null;
  payingTeamName: string | null;
  outcome: BountyOutcome;
  claimingTeamEraId: number | null;
  claimingPlayerId: number | null;
  settlementMessageId: string | null;
}

const SETTLED_BOUNTY_COLUMNS = {
  id: bounties.id,
  amount: bounties.amount,
  reason: bounties.reason,
  payingTeamId: teams.id,
  payingTeamName: teams.name,
  outcome: bounties.outcome,
  claimingTeamEraId: bounties.claimingTeamEraId,
  claimingPlayerId: bounties.claimingPlayerId,
  settlementMessageId: bounties.settlementMessageId,
};

/**
 * One bounty as the player deepdive reads it: enough to total the active
 * ones, find the latest settlement and link to either message.
 */
export interface DeepdiveBounty {
  amount: number;
  outcome: BountyOutcome;
  settledAt: Date | null;
  announcementMessageId: string | null;
  settlementMessageId: string | null;
}

/** The killing player, with the position that identifies a star player. */
export interface BountyClaimingPlayer {
  id: number;
  name: string;
  positionId: number;
  positionName: string;
  isStarPlayer: boolean;
}

/** Who claimed a bounty, as a settlement message names them. */
export interface BountyClaimant {
  teamId: number;
  teamName: string;
  /** The killing player; undefined when none is recorded or the row is gone. */
  player: BountyClaimingPlayer | undefined;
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
   * The player's active bounties with the team paying each, when known,
   * oldest first (id breaks ties between bounties created in the same
   * instant).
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
      .leftJoin(teamEras, eq(teamEras.id, bounties.payingTeamEraId))
      .leftJoin(teams, eq(teams.id, teamEras.teamId))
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
   * The player's active and settled bounties, oldest first by id, for the
   * player deepdive's bounty line. A removed bounty was recorded by mistake,
   * so it is left out.
   */
  findDeepdiveSummary(playerId: number): Promise<DeepdiveBounty[]> {
    return this.db
      .select({
        amount: bounties.amount,
        outcome: bounties.outcome,
        settledAt: bounties.settledAt,
        announcementMessageId: bounties.announcementMessageId,
        settlementMessageId: bounties.settlementMessageId,
      })
      .from(bounties)
      .where(
        and(
          eq(bounties.playerId, playerId),
          inArray(bounties.outcome, ['active', ...SETTLED_BOUNTY_OUTCOMES]),
        ),
      )
      .orderBy(asc(bounties.id));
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
      .leftJoin(teamEras, eq(teamEras.id, bounties.payingTeamEraId))
      .leftJoin(teams, eq(teams.id, teamEras.teamId))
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
      .leftJoin(teamEras, eq(teamEras.id, bounties.payingTeamEraId))
      .leftJoin(teams, eq(teams.id, teamEras.teamId))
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

  /**
   * The bounties of one player settled together at one instant, with the team
   * paying each, when known, oldest first (id breaks ties). Only the outcomes
   * a settlement message announces count: an admin removal is not one of
   * them.
   */
  findSettledAt(key: {
    playerId: number;
    settledAt: Date;
  }): Promise<SettledPlayerBounty[]> {
    return this.db
      .select(SETTLED_BOUNTY_COLUMNS)
      .from(bounties)
      .leftJoin(teamEras, eq(teamEras.id, bounties.payingTeamEraId))
      .leftJoin(teams, eq(teams.id, teamEras.teamId))
      .where(
        and(
          eq(bounties.playerId, key.playerId),
          eq(bounties.settledAt, key.settledAt),
          inArray(bounties.outcome, [...SETTLED_BOUNTY_OUTCOMES]),
        ),
      )
      .orderBy(asc(bounties.createdAt), asc(bounties.id));
  }

  /**
   * The bounties one settlement message announced, with the team paying
   * each, when known, oldest first (id breaks ties). Only the outcomes a
   * settlement message announces count, so a bounty removed after it was
   * announced is left out.
   */
  findBySettlementMessageId(messageId: string): Promise<SettledPlayerBounty[]> {
    return this.db
      .select(SETTLED_BOUNTY_COLUMNS)
      .from(bounties)
      .leftJoin(teamEras, eq(teamEras.id, bounties.payingTeamEraId))
      .leftJoin(teams, eq(teams.id, teamEras.teamId))
      .where(
        and(
          eq(bounties.settlementMessageId, messageId),
          inArray(bounties.outcome, [...SETTLED_BOUNTY_OUTCOMES]),
        ),
      )
      .orderBy(asc(bounties.createdAt), asc(bounties.id));
  }

  /**
   * The ids, ascending, of the players of one era's team eras that an era
   * ending at `settledAt` settles: those with an active bounty, and those
   * with a bounty it already settled as escaped at that instant. The second
   * group keeps the answer the same when the same era ending is handled
   * again after some of its players were settled.
   */
  async findPlayerIdsToSettleInEra(key: {
    eraId: number;
    settledAt: Date;
  }): Promise<number[]> {
    const rows = await this.db
      .selectDistinct({ playerId: bounties.playerId })
      .from(bounties)
      .innerJoin(players, eq(players.id, bounties.playerId))
      .innerJoin(teamEras, eq(teamEras.id, players.teamEraId))
      .where(
        and(
          eq(teamEras.eraId, key.eraId),
          or(
            eq(bounties.outcome, 'active'),
            and(
              eq(bounties.outcome, 'escaped_era_ended'),
              eq(bounties.settledAt, key.settledAt),
            ),
          ),
        ),
      )
      .orderBy(asc(bounties.playerId));
    return rows.map((row) => row.playerId);
  }

  /**
   * The team behind a claiming team era and, when one is given, the claiming
   * player's name and position. `undefined` when the team era does not exist;
   * `player` is undefined when no killer is recorded or their row is missing.
   */
  async findClaimant(claim: {
    teamEraId: number;
    playerId: number | null;
  }): Promise<BountyClaimant | undefined> {
    const teamRows = await this.db
      .select({ teamId: teams.id, teamName: teams.name })
      .from(teamEras)
      .innerJoin(teams, eq(teams.id, teamEras.teamId))
      .where(eq(teamEras.id, claim.teamEraId));
    const team = teamRows.at(0);
    if (team === undefined) return undefined;
    if (claim.playerId === null) return { ...team, player: undefined };
    const playerRows = await this.db
      .select({
        id: players.id,
        name: players.name,
        positionId: positions.id,
        positionName: positions.name,
        isStarPlayer: positions.isStarPlayer,
      })
      .from(players)
      .innerJoin(positions, eq(positions.id, players.positionId))
      .where(eq(players.id, claim.playerId));
    return { ...team, player: playerRows[0] };
  }
}
