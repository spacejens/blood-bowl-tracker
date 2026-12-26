import type { Db, SQL } from '@blood-bowl-tracker/db';
import {
  alias,
  and,
  asc,
  bounties,
  coaches,
  DB,
  desc,
  eq,
  eras,
  inArray,
  players,
  sql,
  teamEras,
  teams,
} from '@blood-bowl-tracker/db';
import type { BountyOutcome } from '@blood-bowl-tracker/domain-enums';
import { SETTLED_BOUNTY_OUTCOMES } from '@blood-bowl-tracker/domain-enums';
import type { FactScope } from '@blood-bowl-tracker/game-data';
import { Inject, Injectable } from '@nestjs/common';

/** A team's bounty gold total; `count` is the gold, to fit the toplist row shape. */
export interface BountyTeamTotal {
  teamId: number;
  name: string;
  count: number;
}

/** A coach's bounty gold total over all their teams. */
export interface BountyCoachTotal {
  coachId: number;
  name: string;
  count: number;
}

/** A player's bounty gold total. */
export interface BountyPlayerTotal {
  playerId: number;
  name: string;
  count: number;
}

/**
 * What a bounty toplist totals: gold put up (posted), gold put on a team's
 * players (placed), gold collected by killing a player (claimed), and gold a
 * player got away from (escaped).
 */
type BountyTotalKind = 'posted' | 'placed' | 'claimed' | 'escaped';

/**
 * The outcomes each total counts. A removed bounty was recorded by mistake,
 * so it never counts. Only `claimed` is collected by anyone: a `killed`
 * bounty's killer is unknown.
 */
const COUNTED_OUTCOMES: Record<BountyTotalKind, readonly BountyOutcome[]> = {
  posted: ['active', ...SETTLED_BOUNTY_OUTCOMES],
  placed: ['active', ...SETTLED_BOUNTY_OUTCOMES],
  claimed: ['claimed'],
  escaped: ['escaped_retired', 'escaped_era_ended'],
};

/**
 * The team era a team or coach total is credited to, joined under this alias
 * so it can differ from the player's team era that scopes the bounty.
 */
const attributedTeamEras = alias(teamEras, 'attributed_team_eras');

/**
 * The team era each total is credited to: the paying one for posted (so a
 * bounty with no paying team counts toward nobody), the claiming one for
 * claimed, and the player's own for placed and escaped.
 */
const ATTRIBUTED_TEAM_ERA_ID = {
  posted: bounties.payingTeamEraId,
  placed: players.teamEraId,
  claimed: bounties.claimingTeamEraId,
  escaped: players.teamEraId,
} as const;

/** The gold of the counted bounties; 0 rather than null for no bounties. */
const TOTAL_GOLD = sql<number>`coalesce(sum(${bounties.amount}), 0)::int`;

/**
 * Bounty gold totals behind the `/insights` bounty toplists, ranked by gold,
 * never by number of bounties, with ties broken by name and then id. A bounty
 * belongs to the era of the player it is on, so every query reaches league
 * and era through `bounties.playerId -> players.teamEraId -> team_eras.eraId
 * -> eras.leagueId`, whichever team era its total is credited to: the paying
 * or claiming team era can be in another era than the player's. Team and
 * coach totals join the credited team era separately, as
 * `attributed_team_eras`. Bounties are not match events, so competition and
 * match category are ignored.
 */
@Injectable()
export class BountyToplistQueriesService {
  constructor(@Inject(DB) private readonly db: Db) {}

  sumBountiesPostedByTeam(
    scope: FactScope,
    limit: number,
  ): Promise<BountyTeamTotal[]> {
    return this.sumByTeam('posted', scope, limit);
  }

  sumBountiesPlacedByTeam(
    scope: FactScope,
    limit: number,
  ): Promise<BountyTeamTotal[]> {
    return this.sumByTeam('placed', scope, limit);
  }

  sumBountiesClaimedByTeam(
    scope: FactScope,
    limit: number,
  ): Promise<BountyTeamTotal[]> {
    return this.sumByTeam('claimed', scope, limit);
  }

  sumBountiesEscapedByTeam(
    scope: FactScope,
    limit: number,
  ): Promise<BountyTeamTotal[]> {
    return this.sumByTeam('escaped', scope, limit);
  }

  sumBountiesPostedByCoach(
    scope: FactScope,
    limit: number,
  ): Promise<BountyCoachTotal[]> {
    return this.sumByCoach('posted', scope, limit);
  }

  sumBountiesPlacedByCoach(
    scope: FactScope,
    limit: number,
  ): Promise<BountyCoachTotal[]> {
    return this.sumByCoach('placed', scope, limit);
  }

  sumBountiesClaimedByCoach(
    scope: FactScope,
    limit: number,
  ): Promise<BountyCoachTotal[]> {
    return this.sumByCoach('claimed', scope, limit);
  }

  sumBountiesEscapedByCoach(
    scope: FactScope,
    limit: number,
  ): Promise<BountyCoachTotal[]> {
    return this.sumByCoach('escaped', scope, limit);
  }

  sumBountiesPlacedByPlayer(
    scope: FactScope,
    limit: number,
  ): Promise<BountyPlayerTotal[]> {
    return this.sumByPlayer('placed', scope, limit);
  }

  sumBountiesEscapedByPlayer(
    scope: FactScope,
    limit: number,
  ): Promise<BountyPlayerTotal[]> {
    return this.sumByPlayer('escaped', scope, limit);
  }

  /**
   * The counted outcomes, narrowed to a league and/or era when given. Both
   * are read off the player's team era (`team_eras`) and its era (`eras`).
   */
  private bountyFilter(
    kind: BountyTotalKind,
    scope: FactScope,
  ): SQL | undefined {
    return and(
      inArray(bounties.outcome, COUNTED_OUTCOMES[kind]),
      scope.leagueId === undefined
        ? undefined
        : eq(eras.leagueId, scope.leagueId),
      scope.eraId === undefined ? undefined : eq(teamEras.eraId, scope.eraId),
    );
  }

  private sumByTeam(
    kind: BountyTotalKind,
    scope: FactScope,
    limit: number,
  ): Promise<BountyTeamTotal[]> {
    return this.db
      .select({ teamId: teams.id, name: teams.name, count: TOTAL_GOLD })
      .from(bounties)
      .innerJoin(players, eq(players.id, bounties.playerId))
      .innerJoin(teamEras, eq(teamEras.id, players.teamEraId))
      .innerJoin(eras, eq(eras.id, teamEras.eraId))
      .innerJoin(
        attributedTeamEras,
        eq(attributedTeamEras.id, ATTRIBUTED_TEAM_ERA_ID[kind]),
      )
      .innerJoin(teams, eq(teams.id, attributedTeamEras.teamId))
      .where(this.bountyFilter(kind, scope))
      .groupBy(teams.id, teams.name)
      .orderBy(desc(TOTAL_GOLD), asc(teams.name), asc(teams.id))
      .limit(limit);
  }

  /** The team query plus one hop, `teams.coachId -> coaches.id`. */
  private sumByCoach(
    kind: BountyTotalKind,
    scope: FactScope,
    limit: number,
  ): Promise<BountyCoachTotal[]> {
    return this.db
      .select({ coachId: coaches.id, name: coaches.name, count: TOTAL_GOLD })
      .from(bounties)
      .innerJoin(players, eq(players.id, bounties.playerId))
      .innerJoin(teamEras, eq(teamEras.id, players.teamEraId))
      .innerJoin(eras, eq(eras.id, teamEras.eraId))
      .innerJoin(
        attributedTeamEras,
        eq(attributedTeamEras.id, ATTRIBUTED_TEAM_ERA_ID[kind]),
      )
      .innerJoin(teams, eq(teams.id, attributedTeamEras.teamId))
      .innerJoin(coaches, eq(coaches.id, teams.coachId))
      .where(this.bountyFilter(kind, scope))
      .groupBy(coaches.id, coaches.name)
      .orderBy(desc(TOTAL_GOLD), asc(coaches.name), asc(coaches.id))
      .limit(limit);
  }

  /**
   * Placed and escaped are both credited to the player's own team era. Needs
   * no star player filter: `/addbounty` does not offer stars, and no imported
   * bounty is on one.
   */
  private sumByPlayer(
    kind: 'placed' | 'escaped',
    scope: FactScope,
    limit: number,
  ): Promise<BountyPlayerTotal[]> {
    return this.db
      .select({ playerId: players.id, name: players.name, count: TOTAL_GOLD })
      .from(bounties)
      .innerJoin(players, eq(players.id, bounties.playerId))
      .innerJoin(teamEras, eq(teamEras.id, players.teamEraId))
      .innerJoin(eras, eq(eras.id, teamEras.eraId))
      .where(this.bountyFilter(kind, scope))
      .groupBy(players.id, players.name)
      .orderBy(desc(TOTAL_GOLD), asc(players.name), asc(players.id))
      .limit(limit);
  }
}
