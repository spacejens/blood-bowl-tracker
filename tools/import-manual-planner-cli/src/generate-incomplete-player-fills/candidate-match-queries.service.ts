import type { DbOrTx } from '@blood-bowl-tracker/db';
import {
  and,
  competitions,
  eq,
  inArray,
  isPlayed,
  matches,
  matchEvents,
  matchTeams,
  max,
  min,
  or,
  playedAtOf,
  sql,
} from '@blood-bowl-tracker/db';
import { Injectable } from '@nestjs/common';

import type {
  DeathTimeRow,
  LastNamedTimeRow,
  StatReductionEventRow,
  TeamCompetitionRow,
} from './fill-plan.types';
import type { ConsequenceRow, PlayerTeamEra } from './fill-query.types';
import {
  STAT_REDUCTION_CHARACTERISTIC,
  STAT_REDUCTION_TYPES,
  type StatReductionType,
} from './fill-query-conditions';
import { FillRowShapesService } from './fill-row-shapes.service';

/** The match-event reads about the candidates: reductions, deaths and the competitions around them. */
@Injectable()
export class CandidateMatchQueriesService {
  constructor(private readonly shapes: FillRowShapesService) {}

  async consequences(
    tx: DbOrTx,
    playerIds: number[],
  ): Promise<ConsequenceRow[]> {
    if (playerIds.length === 0) {
      return [];
    }
    return tx
      .select({
        // Never null: the filter keeps only candidate ids.
        playerId: sql<number>`${matchEvents.consequencePlayerId}`,
        hasStatReduction: sql<boolean>`bool_or(${inArray(matchEvents.consequenceType, STAT_REDUCTION_TYPES)})`,
        hasDeath: sql<boolean>`bool_or(${eq(matchEvents.consequenceType, 'death')})`,
      })
      .from(matchEvents)
      .where(
        and(
          inArray(matchEvents.consequencePlayerId, playerIds),
          inArray(matchEvents.consequenceType, [
            ...STAT_REDUCTION_TYPES,
            'death',
          ]),
        ),
      )
      .groupBy(matchEvents.consequencePlayerId);
  }

  /**
   * For each candidate with a death match event, when the earliest such
   * match was played, unless a match played later names him in any event
   * (acting or receiving): then his death is contradicted and he gets none.
   */
  async deathTimes(tx: DbOrTx, playerIds: number[]): Promise<DeathTimeRow[]> {
    if (playerIds.length === 0) {
      return [];
    }
    const deaths = await tx
      .select({
        playerId: sql<number>`${matchEvents.consequencePlayerId}`,
        diedAt: min(matches.playedAt),
      })
      .from(matchEvents)
      .innerJoin(matches, eq(matches.id, matchEvents.matchId))
      .where(
        and(
          isPlayed(matches),
          eq(matchEvents.consequenceType, 'death'),
          inArray(matchEvents.consequencePlayerId, playerIds),
        ),
      )
      .groupBy(matchEvents.consequencePlayerId);
    if (deaths.length === 0) {
      return [];
    }
    const lastNamed = new Map(
      (
        await this.lastNamedTimes(
          tx,
          deaths.map((death) => death.playerId),
        )
      ).map((row) => [row.playerId, row.lastNamedAt]),
    );
    return deaths.flatMap(({ playerId, diedAt: storedDiedAt }) => {
      const diedAt = this.shapes.matchTime(storedDiedAt);
      const lastNamedAt = lastNamed.get(playerId);
      // Written so that an unreadable time, which compares false, drops the
      // death rather than accepting it.
      const noneLater =
        lastNamedAt === undefined || lastNamedAt.getTime() <= diedAt.getTime();
      return noneLater ? [{ playerId, diedAt }] : [];
    });
  }

  /** For each player any event of a played match names (acting or receiving), when the last such match was played. */
  async lastNamedTimes(
    tx: DbOrTx,
    playerIds: number[],
  ): Promise<LastNamedTimeRow[]> {
    if (playerIds.length === 0) {
      return [];
    }
    const appearances = await tx
      .select({
        actingPlayerId: matchEvents.actingPlayerId,
        consequencePlayerId: matchEvents.consequencePlayerId,
        lastPlayedAt: max(matches.playedAt),
      })
      .from(matchEvents)
      .innerJoin(matches, eq(matches.id, matchEvents.matchId))
      .where(
        and(
          isPlayed(matches),
          or(
            inArray(matchEvents.actingPlayerId, playerIds),
            inArray(matchEvents.consequencePlayerId, playerIds),
          ),
        ),
      )
      .groupBy(matchEvents.actingPlayerId, matchEvents.consequencePlayerId);
    return playerIds.flatMap((playerId) => {
      const times = appearances
        .filter(
          (row) =>
            row.actingPlayerId === playerId ||
            row.consequencePlayerId === playerId,
        )
        .map((row) => this.shapes.matchTime(row.lastPlayedAt).getTime());
      return times.length === 0
        ? []
        : [{ playerId, lastNamedAt: new Date(Math.max(...times)) }];
    });
  }

  async statReductionEvents(
    tx: DbOrTx,
    playerIds: number[],
  ): Promise<StatReductionEventRow[]> {
    if (playerIds.length === 0) {
      return [];
    }
    const rows = await tx
      .select({
        playerId: sql<number>`${matchEvents.consequencePlayerId}`,
        // Always a stat-reduction type: the filter keeps only those.
        consequenceType: sql<StatReductionType>`${matchEvents.consequenceType}`,
        competitionId: matches.competitionId,
        playedAt: playedAtOf(matches),
      })
      .from(matchEvents)
      .innerJoin(matches, eq(matches.id, matchEvents.matchId))
      .where(
        and(
          isPlayed(matches),
          inArray(matchEvents.consequencePlayerId, playerIds),
          inArray(matchEvents.consequenceType, STAT_REDUCTION_TYPES),
        ),
      );
    return rows.map((row) => ({
      playerId: row.playerId,
      characteristic: STAT_REDUCTION_CHARACTERISTIC[row.consequenceType],
      competitionId: row.competitionId,
      playedAt: row.playedAt,
    }));
  }

  /**
   * Every competition each player's team era played a match in, with its
   * type, the first and last such match, and the competition's last match
   * across all teams, which is later when the era stopped playing early.
   */
  async teamCompetitions(
    tx: DbOrTx,
    players: PlayerTeamEra[],
  ): Promise<TeamCompetitionRow[]> {
    if (players.length === 0) {
      return [];
    }
    const rows = await tx
      .select({
        teamEraId: matchTeams.teamEraId,
        competitionId: matches.competitionId,
        competitionType: competitions.type,
        firstPlayedAt: min(matches.playedAt),
        lastPlayedAt: max(matches.playedAt),
      })
      .from(matchTeams)
      .innerJoin(matches, eq(matches.id, matchTeams.matchId))
      .innerJoin(competitions, eq(competitions.id, matches.competitionId))
      .where(
        and(
          isPlayed(matches),
          inArray(matchTeams.teamEraId, [
            ...new Set(players.map((player) => player.teamEraId)),
          ]),
        ),
      )
      .groupBy(matchTeams.teamEraId, matches.competitionId, competitions.type);
    if (rows.length === 0) {
      return [];
    }
    const ends = await tx
      .select({
        competitionId: matches.competitionId,
        endedAt: max(matches.playedAt),
      })
      .from(matches)
      .where(
        and(
          isPlayed(matches),
          inArray(matches.competitionId, [
            ...new Set(rows.map((row) => row.competitionId)),
          ]),
        ),
      )
      .groupBy(matches.competitionId);
    const endedAt = new Map(
      ends.map((end) => [end.competitionId, end.endedAt]),
    );
    return players.flatMap((player) =>
      rows
        .filter((row) => row.teamEraId === player.teamEraId)
        .map((row) => ({
          playerId: player.playerId,
          competitionId: row.competitionId,
          competitionType: row.competitionType,
          firstPlayedAt: this.shapes.matchTime(row.firstPlayedAt),
          lastPlayedAt: this.shapes.matchTime(row.lastPlayedAt),
          competitionEndedAt: this.shapes.matchTime(
            endedAt.get(row.competitionId) ?? null,
          ),
        })),
    );
  }
}
