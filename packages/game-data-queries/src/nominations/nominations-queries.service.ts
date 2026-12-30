import type { Db } from '@blood-bowl-tracker/db';
import {
  and,
  asc,
  competitionGroups,
  competitionNominations,
  competitions,
  count,
  DB,
  desc,
  eq,
  eras,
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
import type { FactScope } from '@blood-bowl-tracker/game-data';
import { Inject, Injectable } from '@nestjs/common';

import { aggregateRow } from '../shared/aggregate-row';
import { LikePatternService } from '../shared/like-pattern.service';

/** One standing nomination, with the names it is shown by. */
export interface NominationDetail {
  id: number;
  competitionId: number;
  competitionName: string;
  playerId: number;
  playerName: string;
  /**
   * The match it is about. Null, with its name and the time it was played,
   * when it is about no match or the match does not count as played.
   */
  matchId: number | null;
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
  matchId: matches.id,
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

/** How many nominations stand, by who made them. */
export interface NominationCounts {
  byUsers: number;
  byBot: number;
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

  /** Every nomination with the names it is shown by, not yet filtered. */
  private selectNominations() {
    return this.db
      .select(NOMINATION_COLUMNS)
      .from(nominations)
      .innerJoin(competitions, eq(competitions.id, nominations.competitionId))
      .innerJoin(players, eq(players.id, nominations.playerId))
      .leftJoin(
        matches,
        and(eq(matches.id, nominations.matchId), isPlayed(matches)),
      );
  }

  async findById(id: number): Promise<NominationDetail | undefined> {
    const [nomination] = await this.selectNominations().where(
      and(eq(nominations.id, id), isNull(nominations.removedAt)),
    );
    return nomination;
  }

  /** A competition's nominations, oldest first. */
  async listByCompetition(competitionId: number): Promise<NominationDetail[]> {
    return this.selectNominations()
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
   * competition takes nominations now, or for an admin anyone's where voting
   * is not over.
   */
  async searchRemovable({
    prefix,
    limit,
    by,
  }: RemovableNominationSearch): Promise<NominationDetail[]> {
    return this.selectNominations()
      .innerJoin(
        competitionNominations,
        eq(competitionNominations.competitionId, nominations.competitionId),
      )
      .where(
        and(
          ilike(players.name, `${this.likePattern.escape(prefix)}%`),
          isNull(nominations.removedAt),
          by.isAdmin
            ? and(
                ne(competitionNominations.stage, 'awarded'),
                ne(competitionNominations.stage, 'unawarded'),
              )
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

  /**
   * Counts nominations whatever stage their competition is in. A scope field
   * left out does not narrow the count.
   */
  async countByNominator(
    scope: Pick<FactScope, 'leagueId' | 'eraId' | 'competitionId'> = {},
  ): Promise<NominationCounts> {
    const rows = await this.db
      .select({
        byUsers: count(sql`case when not ${nominations.byBot} then 1 end`),
        byBot: count(sql`case when ${nominations.byBot} then 1 end`),
      })
      .from(nominations)
      .innerJoin(competitions, eq(competitions.id, nominations.competitionId))
      .innerJoin(eras, eq(eras.id, competitions.eraId))
      .where(
        and(
          isNull(nominations.removedAt),
          scope.leagueId === undefined
            ? undefined
            : eq(eras.leagueId, scope.leagueId),
          scope.eraId === undefined
            ? undefined
            : eq(competitions.eraId, scope.eraId),
          scope.competitionId === undefined
            ? undefined
            : eq(nominations.competitionId, scope.competitionId),
        ),
      );
    return aggregateRow(rows);
  }
}
