import type { Db } from '@blood-bowl-tracker/db';
import {
  and,
  asc,
  competitionGroups,
  competitionNominations,
  competitions,
  DB,
  desc,
  eq,
  exists,
  ilike,
  isNull,
  isPlayed,
  leagues,
  matches,
  ne,
  nominations,
  players,
  sql,
  takesNominationsNow,
} from '@blood-bowl-tracker/db';
import { Inject, Injectable } from '@nestjs/common';

import { LikePatternService } from '../shared/like-pattern.service';

/** One standing nomination, with the names it is shown by. */
export interface NominationDetail {
  id: number;
  competitionId: number;
  competitionName: string;
  playerId: number;
  playerName: string;
  /** Null, with the time it was played, when it is not about one match. */
  matchName: string | null;
  matchPlayedAt: Date | null;
  reason: string;
  nominatorDiscordUserId: string;
  byBot: boolean;
}

const NOMINATION_COLUMNS = {
  id: nominations.id,
  competitionId: nominations.competitionId,
  competitionName: competitions.name,
  playerId: nominations.playerId,
  playerName: players.name,
  matchName: matches.name,
  matchPlayedAt: matches.playedAt,
  reason: nominations.reason,
  nominatorDiscordUserId: nominations.nominatorDiscordUserId,
  byBot: nominations.byBot,
};

/** A competition with standing nominations, as autocomplete labels it. */
export interface NominatedCompetition {
  id: number;
  name: string;
  leagueName: string;
  startDate: string | null;
  endDate: string | null;
}

/** What a search for nominations someone may remove looks for. */
export interface RemovableNominationSearch {
  /** What the player's name starts with, matched literally. */
  prefix: string;
  limit: number;
  by: { discordUserId: string; isAdmin: boolean };
}

/**
 * Reads stored nominations. Removed ones are left out everywhere. The match
 * of a nomination is shown only while it counts as played.
 */
@Injectable()
export class NominationsQueriesService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly likePattern: LikePatternService,
  ) {}

  async findById(id: number): Promise<NominationDetail | undefined> {
    const [nomination] = await this.db
      .select(NOMINATION_COLUMNS)
      .from(nominations)
      .innerJoin(competitions, eq(competitions.id, nominations.competitionId))
      .innerJoin(players, eq(players.id, nominations.playerId))
      .leftJoin(
        matches,
        and(eq(matches.id, nominations.matchId), isPlayed(matches)),
      )
      .where(and(eq(nominations.id, id), isNull(nominations.removedAt)));
    return nomination;
  }

  /** A competition's nominations, oldest first. */
  async listByCompetition(competitionId: number): Promise<NominationDetail[]> {
    return this.db
      .select(NOMINATION_COLUMNS)
      .from(nominations)
      .innerJoin(competitions, eq(competitions.id, nominations.competitionId))
      .innerJoin(players, eq(players.id, nominations.playerId))
      .leftJoin(
        matches,
        and(eq(matches.id, nominations.matchId), isPlayed(matches)),
      )
      .where(
        and(
          eq(nominations.competitionId, competitionId),
          isNull(nominations.removedAt),
        ),
      )
      .orderBy(asc(nominations.createdAt), asc(nominations.id));
  }

  /**
   * The nominations `by` may remove, newest first: their own where the
   * competition takes nominations now, or for an admin anyone's where the
   * trophy is not awarded yet.
   */
  async searchRemovable({
    prefix,
    limit,
    by,
  }: RemovableNominationSearch): Promise<NominationDetail[]> {
    return this.db
      .select(NOMINATION_COLUMNS)
      .from(nominations)
      .innerJoin(competitions, eq(competitions.id, nominations.competitionId))
      .innerJoin(
        competitionNominations,
        eq(competitionNominations.competitionId, nominations.competitionId),
      )
      .innerJoin(players, eq(players.id, nominations.playerId))
      .leftJoin(
        matches,
        and(eq(matches.id, nominations.matchId), isPlayed(matches)),
      )
      .where(
        and(
          ilike(players.name, `${this.likePattern.escape(prefix)}%`),
          isNull(nominations.removedAt),
          by.isAdmin
            ? ne(competitionNominations.stage, 'awarded')
            : and(
                eq(nominations.nominatorDiscordUserId, by.discordUserId),
                takesNominationsNow(competitionNominations),
              ),
        ),
      )
      .orderBy(desc(nominations.createdAt), desc(nominations.id))
      .limit(limit);
  }

  /** Competitions in any stage that have nominations, newest first. */
  async searchCompetitions(
    prefix: string,
    limit: number,
  ): Promise<NominatedCompetition[]> {
    return this.db
      .select({
        id: competitions.id,
        name: competitions.name,
        leagueName: leagues.name,
        startDate: competitions.startDate,
        endDate: competitions.endDate,
      })
      .from(competitions)
      .innerJoin(
        competitionGroups,
        eq(competitionGroups.id, competitions.competitionGroupId),
      )
      .innerJoin(leagues, eq(leagues.id, competitionGroups.leagueId))
      .where(
        and(
          ilike(competitions.name, `${this.likePattern.escape(prefix)}%`),
          exists(
            this.db
              .select({ id: nominations.id })
              .from(nominations)
              .where(
                and(
                  eq(nominations.competitionId, competitions.id),
                  isNull(nominations.removedAt),
                ),
              ),
          ),
        ),
      )
      .orderBy(
        sql`${competitions.startDate} desc nulls last`,
        desc(competitions.id),
      )
      .limit(limit);
  }
}
