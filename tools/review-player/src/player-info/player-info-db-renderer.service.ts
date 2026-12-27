import type { Db } from '@blood-bowl-tracker/db';
import {
  and,
  asc,
  DB,
  eq,
  eras,
  externalSystems,
  ne,
  playerExternalIds,
  players,
  positions,
  teamEras,
  teams,
} from '@blood-bowl-tracker/db';
import type { TableCell } from '@blood-bowl-tracker/review-harness';
import { HtmlService } from '@blood-bowl-tracker/review-harness';
import { Inject, Injectable } from '@nestjs/common';

import type { SampledPlayer } from '../shared/review.types';

/**
 * Renders what the importers actually stored about a player: identity, the
 * team era they belong to, their position, whether they are marked a
 * journeyman, every other team era that hired
 * the same star player, and every external id they carry. SPP totals are
 * deliberately absent — they open the career-history panel pair.
 */
@Injectable()
export class PlayerInfoDbRendererService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly html: HtmlService,
  ) {}

  async render(player: SampledPlayer): Promise<string> {
    const rows = await this.db
      .select({
        playerId: players.id,
        playerName: players.name,
        teamName: teams.name,
        positionName: positions.name,
        isStarPlayer: positions.isStarPlayer,
        isJourneyman: players.isJourneyman,
        positionId: players.positionId,
        eraName: eras.name,
      })
      .from(players)
      .innerJoin(teamEras, eq(teamEras.id, players.teamEraId))
      .innerJoin(teams, eq(teams.id, teamEras.teamId))
      .innerJoin(eras, eq(eras.id, teamEras.eraId))
      .innerJoin(positions, eq(positions.id, players.positionId))
      .where(eq(players.id, player.playerId));

    const stored = rows.at(0);
    if (stored === undefined) {
      return this.html.note(
        `No player row with id ${player.playerId} in the database.`,
      );
    }

    const externalIds = await this.externalIds(player.playerId);
    const otherHires = stored.isStarPlayer
      ? await this.otherHires(stored.positionId, player.playerId)
      : [];
    return this.html.table(
      ['Field', 'Value'],
      [
        ['Database id', String(stored.playerId)],
        ['Name', stored.playerName],
        ['Team', stored.teamName],
        ['Position', stored.positionName],
        ['Star player position', stored.isStarPlayer ? 'yes' : 'no'],
        ['Journeyman', stored.isJourneyman ? 'yes' : 'no'],
        ['Era', stored.eraName],
        ...otherHires,
        ...externalIds,
      ],
    );
  }

  private async externalIds(playerId: number): Promise<TableCell[][]> {
    const rows = await this.db
      .select({
        systemName: externalSystems.name,
        externalId: playerExternalIds.externalId,
      })
      .from(playerExternalIds)
      .innerJoin(
        externalSystems,
        eq(externalSystems.id, playerExternalIds.externalSystemId),
      )
      .where(eq(playerExternalIds.playerId, playerId))
      .orderBy(asc(externalSystems.name), asc(playerExternalIds.externalId));
    return rows.map((row) => [
      `External id (${row.systemName})`,
      row.externalId,
    ]);
  }

  /**
   * Every OTHER team era that hired the same star player, one row per team
   * era. A star's identity is its position: each hire is its own
   * `players` row, so a star's full history is every row sharing this
   * `position_id`. A single team era can itself hold many of those rows —
   * TP assigns a fresh lineup id to a star's inducement on every match hire,
   * so e.g. one star hired 17 times by the same team in the same era yields
   * 17 `players` rows for that one team era — so the (team, era) pairs are
   * deduplicated before rendering; each team era the star played for is
   * listed once, not once per hire. Only queried for a star position — a
   * regular player belongs to exactly one team era for their whole career,
   * so the result would always be empty.
   */
  private async otherHires(
    positionId: number,
    playerId: number,
  ): Promise<TableCell[][]> {
    const rows = await this.db
      .select({ teamName: teams.name, eraName: eras.name })
      .from(players)
      .innerJoin(teamEras, eq(teamEras.id, players.teamEraId))
      .innerJoin(teams, eq(teams.id, teamEras.teamId))
      .innerJoin(eras, eq(eras.id, teamEras.eraId))
      .where(and(eq(players.positionId, positionId), ne(players.id, playerId)))
      .orderBy(asc(teams.name), asc(eras.name));

    const uniqueHires = new Map<
      string,
      { teamName: string; eraName: string }
    >();
    for (const row of rows) {
      uniqueHires.set(`${row.teamName}\0${row.eraName}`, row);
    }

    if (uniqueHires.size === 0) {
      return [['Other hires', 'none']];
    }
    return uniqueHires
      .values()
      .map((row) => ['Other hire', `${row.teamName} (${row.eraName})`])
      .toArray();
  }
}
