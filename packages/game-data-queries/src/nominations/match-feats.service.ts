import type { Db } from '@blood-bowl-tracker/db';
import {
  and,
  asc,
  DB,
  eq,
  gte,
  inArray,
  isPlayed,
  matches,
  matchEvents,
  playedAtOf,
  players as playersTable,
  positions,
  sql,
} from '@blood-bowl-tracker/db';
import { Inject, Injectable } from '@nestjs/common';

import type {
  MatchFeatPlayer,
  PlayerMatchFeats,
} from './match-feat-rules.service';
import { MatchFeatRulesService } from './match-feat-rules.service';

export interface MatchFeats {
  competitionId: number;
  /** Ordered by player id; empty when nobody met any feat. */
  players: PlayerMatchFeats[];
}

/**
 * The players who did something rare in one played match. Career SPP going
 * into the match is the stored total less what the player has earned from it
 * onwards.
 */
@Injectable()
export class MatchFeatsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly rules: MatchFeatRulesService,
  ) {}

  /** Undefined for a match that does not exist or is not played. */
  async findByMatch(matchId: number): Promise<MatchFeats | undefined> {
    const [match] = await this.db
      .select({
        competitionId: matches.competitionId,
        playedAt: playedAtOf(matches),
        winningMatchTeamId: matches.winningMatchTeamId,
      })
      .from(matches)
      .where(and(eq(matches.id, matchId), isPlayed(matches)));
    if (match === undefined) {
      return undefined;
    }
    const { competitionId, playedAt, winningMatchTeamId } = match;
    const events = await this.db
      .select({
        actionType: matchEvents.actionType,
        actingPlayerId: matchEvents.actingPlayerId,
        actingMatchTeamId: matchEvents.actingMatchTeamId,
        consequenceType: matchEvents.consequenceType,
        consequencePlayerId: matchEvents.consequencePlayerId,
        consequenceMatchTeamId: matchEvents.consequenceMatchTeamId,
        sppValue: matchEvents.sppValue,
      })
      .from(matchEvents)
      .where(eq(matchEvents.matchId, matchId))
      .orderBy(asc(matchEvents.id));
    const playerIds = [
      ...new Set(
        events
          .flatMap((event) => [event.actingPlayerId, event.consequencePlayerId])
          .filter((id) => id !== null),
      ),
    ];
    if (playerIds.length === 0) {
      return { competitionId, players: [] };
    }
    const players = await this.findPlayers(playerIds, playedAt);
    return {
      competitionId,
      players: this.rules.evaluate({ events, players, winningMatchTeamId }),
    };
  }

  private async findPlayers(
    playerIds: number[],
    playedAt: Date,
  ): Promise<MatchFeatPlayer[]> {
    const rows = await this.db
      .select({
        id: playersTable.id,
        name: playersTable.name,
        isStarPlayer: positions.isStarPlayer,
        sppTotal: playersTable.sppTotal,
      })
      .from(playersTable)
      .innerJoin(positions, eq(positions.id, playersTable.positionId))
      .where(inArray(playersTable.id, playerIds))
      .orderBy(asc(playersTable.id));
    // MVP awards are included here, since the stored total includes them.
    const sums = await this.db
      .select({
        playerId: matchEvents.actingPlayerId,
        spp: sql<number>`coalesce(sum(${matchEvents.sppValue}), 0)::int`,
      })
      .from(matchEvents)
      .innerJoin(matches, eq(matches.id, matchEvents.matchId))
      .where(
        and(
          inArray(matchEvents.actingPlayerId, playerIds),
          isPlayed(matches),
          gte(matches.playedAt, playedAt),
        ),
      )
      .groupBy(matchEvents.actingPlayerId);
    const sppSince = new Map(sums.map(({ playerId, spp }) => [playerId, spp]));
    return rows.map(({ sppTotal, ...player }) => ({
      ...player,
      careerSppBefore:
        sppTotal === null
          ? undefined
          : sppTotal - (sppSince.get(player.id) ?? 0),
    }));
  }
}
