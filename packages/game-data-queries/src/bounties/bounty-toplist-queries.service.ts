import type { Db, SQL } from '@blood-bowl-tracker/db';
import {
  and,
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

/**
 * Bounty gold totals behind the `/insights` bounty toplists, ranked by gold,
 * never by number of bounties. Every query joins the bounty's player and the
 * team era its total is credited to; league and era are read off that team
 * era. The paying, claiming and player's team eras are all in the bounty's
 * era (a bounty is paid by a team era of the player's era and claimed in a
 * match of that era), so the era scope is the era of the player the bounty is
 * on whichever one is joined. Bounties are not match events, so competition
 * and match category are ignored.
 */
@Injectable()
export class BountyToplistQueriesService {
  constructor(@Inject(DB) private readonly db: Db) {}

  sumBountiesPostedByTeam(scope: FactScope, limit: number) {
    return this.sumByTeam('posted', scope, limit);
  }

  sumBountiesPlacedByTeam(scope: FactScope, limit: number) {
    return this.sumByTeam('placed', scope, limit);
  }

  sumBountiesClaimedByTeam(scope: FactScope, limit: number) {
    return this.sumByTeam('claimed', scope, limit);
  }

  sumBountiesEscapedByTeam(scope: FactScope, limit: number) {
    return this.sumByTeam('escaped', scope, limit);
  }

  sumBountiesPostedByCoach(scope: FactScope, limit: number) {
    return this.sumByCoach('posted', scope, limit);
  }

  sumBountiesPlacedByCoach(scope: FactScope, limit: number) {
    return this.sumByCoach('placed', scope, limit);
  }

  sumBountiesClaimedByCoach(scope: FactScope, limit: number) {
    return this.sumByCoach('claimed', scope, limit);
  }

  sumBountiesEscapedByCoach(scope: FactScope, limit: number) {
    return this.sumByCoach('escaped', scope, limit);
  }

  sumBountiesPlacedByPlayer(scope: FactScope, limit: number) {
    return this.sumByPlayer('placed', scope, limit);
  }

  sumBountiesEscapedByPlayer(scope: FactScope, limit: number) {
    return this.sumByPlayer('escaped', scope, limit);
  }

  /** The counted outcomes, narrowed to a league and/or era when given. */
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
    const total = sql<number>`coalesce(sum(${bounties.amount}), 0)::int`;
    return this.db
      .select({ teamId: teams.id, name: teams.name, count: total })
      .from(bounties)
      .innerJoin(players, eq(players.id, bounties.playerId))
      .innerJoin(teamEras, eq(teamEras.id, ATTRIBUTED_TEAM_ERA_ID[kind]))
      .innerJoin(eras, eq(eras.id, teamEras.eraId))
      .innerJoin(teams, eq(teams.id, teamEras.teamId))
      .where(this.bountyFilter(kind, scope))
      .groupBy(teams.id, teams.name)
      .orderBy(desc(total))
      .limit(limit);
  }

  /** The team query plus one hop, `teams.coachId -> coaches.id`. */
  private sumByCoach(
    kind: BountyTotalKind,
    scope: FactScope,
    limit: number,
  ): Promise<BountyCoachTotal[]> {
    const total = sql<number>`coalesce(sum(${bounties.amount}), 0)::int`;
    return this.db
      .select({ coachId: coaches.id, name: coaches.name, count: total })
      .from(bounties)
      .innerJoin(players, eq(players.id, bounties.playerId))
      .innerJoin(teamEras, eq(teamEras.id, ATTRIBUTED_TEAM_ERA_ID[kind]))
      .innerJoin(eras, eq(eras.id, teamEras.eraId))
      .innerJoin(teams, eq(teams.id, teamEras.teamId))
      .innerJoin(coaches, eq(coaches.id, teams.coachId))
      .where(this.bountyFilter(kind, scope))
      .groupBy(coaches.id, coaches.name)
      .orderBy(desc(total))
      .limit(limit);
  }

  private sumByPlayer(
    kind: 'placed' | 'escaped',
    scope: FactScope,
    limit: number,
  ): Promise<BountyPlayerTotal[]> {
    const total = sql<number>`coalesce(sum(${bounties.amount}), 0)::int`;
    return this.db
      .select({ playerId: players.id, name: players.name, count: total })
      .from(bounties)
      .innerJoin(players, eq(players.id, bounties.playerId))
      .innerJoin(teamEras, eq(teamEras.id, ATTRIBUTED_TEAM_ERA_ID[kind]))
      .innerJoin(eras, eq(eras.id, teamEras.eraId))
      .where(this.bountyFilter(kind, scope))
      .groupBy(players.id, players.name)
      .orderBy(desc(total))
      .limit(limit);
  }
}
