import type { Db } from '@blood-bowl-tracker/db';
import {
  and,
  asc,
  competitionNominations,
  competitions,
  competitionTeams,
  DB,
  desc,
  eq,
  ilike,
  inArray,
  isNull,
  isPlayed,
  lte,
  matches,
  matchEvents,
  matchTeams,
  not,
  or,
  playedAtOf,
  players,
  positions,
  type SQL,
  takesNominationsNow,
  teamEras,
  teams,
} from '@blood-bowl-tracker/db';
import { Inject, Injectable } from '@nestjs/common';

import { LikePatternService } from '../shared/like-pattern.service';

/** A competition that takes nominations right now. */
export interface NominationCompetition {
  id: number;
  name: string;
}

/** A player who can be nominated. */
export interface NominationCandidate {
  id: number;
  name: string;
}

/** A played match a nomination can be about. */
export interface NominationMatch {
  id: number;
  name: string;
  playedAt: Date;
  /** The teams that took part, in the order they are recorded. */
  teamNames: string[];
}

/** What an eligible-player search looks for. */
export interface CandidateSearch {
  competitionId: number;
  /** What the player's name starts with, matched literally. */
  prefix: string;
  limit: number;
}

/**
 * Who can be nominated right now, and for which matches. Star players never
 * can. Anyone else can when they have a match event, acting or affected, in
 * one of the competition's played matches, or when their team is registered
 * for it and they are neither dead nor retired. A player of unknown status
 * counts as available.
 */
@Injectable()
export class NominationCandidatesService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly likePattern: LikePatternService,
  ) {}

  /** Every competition that takes nominations now, by name. */
  async listOpenCompetitions(): Promise<NominationCompetition[]> {
    return this.db
      .select({ id: competitions.id, name: competitions.name })
      .from(competitionNominations)
      .innerJoin(
        competitions,
        eq(competitions.id, competitionNominations.competitionId),
      )
      .where(takesNominationsNow(competitionNominations))
      .orderBy(asc(competitions.name), asc(competitions.id));
  }

  /** The eligible players whose name starts with `prefix`, by name. */
  async searchEligiblePlayers({
    competitionId,
    prefix,
    limit,
  }: CandidateSearch): Promise<NominationCandidate[]> {
    return this.db
      .select({ id: players.id, name: players.name })
      .from(players)
      .innerJoin(positions, eq(positions.id, players.positionId))
      .where(
        and(
          ilike(players.name, `${this.likePattern.escape(prefix)}%`),
          this.isEligible(competitionId),
        ),
      )
      .orderBy(asc(players.name), asc(players.id))
      .limit(limit);
  }

  /** The player, if they are eligible for the competition. */
  async findEligiblePlayer(
    competitionId: number,
    playerId: number,
  ): Promise<NominationCandidate | undefined> {
    const [player] = await this.db
      .select({ id: players.id, name: players.name })
      .from(players)
      .innerJoin(positions, eq(positions.id, players.positionId))
      .where(and(eq(players.id, playerId), this.isEligible(competitionId)));
    return player;
  }

  /**
   * The competition's played matches the player's team took part in, most
   * recent first. Nothing played after the match the player died in is
   * included. One team plays few matches in a competition, so all of them are
   * returned.
   */
  async findPlayerMatches(
    competitionId: number,
    playerId: number,
  ): Promise<NominationMatch[]> {
    const diedAt = await this.findDeathTime(playerId);
    const played = await this.db
      .select({
        id: matches.id,
        name: matches.name,
        playedAt: playedAtOf(matches),
      })
      .from(matches)
      .innerJoin(matchTeams, eq(matchTeams.matchId, matches.id))
      .innerJoin(players, eq(players.teamEraId, matchTeams.teamEraId))
      .where(
        and(
          eq(matches.competitionId, competitionId),
          eq(players.id, playerId),
          isPlayed(matches),
          diedAt && lte(matches.playedAt, diedAt),
        ),
      )
      .orderBy(desc(matches.playedAt), desc(matches.id));
    if (played.length === 0) {
      return [];
    }
    const sides = await this.db
      .select({ matchId: matchTeams.matchId, teamName: teams.name })
      .from(matchTeams)
      .innerJoin(teamEras, eq(teamEras.id, matchTeams.teamEraId))
      .innerJoin(teams, eq(teams.id, teamEras.teamId))
      .where(
        inArray(
          matchTeams.matchId,
          played.map((match) => match.id),
        ),
      )
      .orderBy(asc(matchTeams.id));
    const sidesByMatch = Map.groupBy(sides, (side) => side.matchId);
    return played.map((match) => ({
      ...match,
      teamNames: (sidesByMatch.get(match.id) ?? []).map(
        (side) => side.teamName,
      ),
    }));
  }

  /**
   * When the match the player died in was played; `undefined` for a player
   * with no recorded death. A death is a `death` consequence on the player,
   * the first one if there are several, as for the deepdive's killer.
   */
  private async findDeathTime(playerId: number): Promise<Date | undefined> {
    const [death] = await this.db
      .select({ playedAt: playedAtOf(matches) })
      .from(matchEvents)
      .innerJoin(matches, eq(matches.id, matchEvents.matchId))
      .where(
        and(
          eq(matchEvents.consequencePlayerId, playerId),
          eq(matchEvents.consequenceType, 'death'),
          isPlayed(matches),
        ),
      )
      .orderBy(asc(matchEvents.id))
      .limit(1);
    return death?.playedAt;
  }

  /**
   * The eligibility rule, for a query over `players` joined to `positions`.
   * Its subqueries do not depend on the outer row, so each runs once rather
   * than once per player.
   */
  private isEligible(competitionId: number): SQL | undefined {
    const acting = this.db
      .select({ playerId: matchEvents.actingPlayerId })
      .from(matchEvents)
      .innerJoin(matches, eq(matches.id, matchEvents.matchId))
      .where(and(eq(matches.competitionId, competitionId), isPlayed(matches)));
    const affected = this.db
      .select({ playerId: matchEvents.consequencePlayerId })
      .from(matchEvents)
      .innerJoin(matches, eq(matches.id, matchEvents.matchId))
      .where(and(eq(matches.competitionId, competitionId), isPlayed(matches)));
    const registered = this.db
      .select({ teamEraId: competitionTeams.teamEraId })
      .from(competitionTeams)
      .where(eq(competitionTeams.competitionId, competitionId));
    return and(
      eq(positions.isStarPlayer, false),
      or(
        inArray(players.id, acting),
        inArray(players.id, affected),
        and(
          inArray(players.teamEraId, registered),
          or(
            isNull(players.status),
            not(inArray(players.status, ['dead', 'retired'])),
          ),
        ),
      ),
    );
  }
}
