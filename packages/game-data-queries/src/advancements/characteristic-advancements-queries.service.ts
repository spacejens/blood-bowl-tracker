import type { Db } from '@blood-bowl-tracker/db';
import { and, asc, DB, eq, playerAdvancements } from '@blood-bowl-tracker/db';
import type { PlayerCharacteristic } from '@blood-bowl-tracker/domain-enums';
import { Inject, Injectable } from '@nestjs/common';

/** One characteristic increase a player has. */
export interface PlayerCharacteristicAdvancementRow {
  characteristic: PlayerCharacteristic;
  advancementOrder: number | null;
  orderConfirmed: boolean;
}

/** A player's characteristic increases. Removed rows are never returned. */
@Injectable()
export class CharacteristicAdvancementsQueriesService {
  constructor(@Inject(DB) private readonly db: Db) {}

  /**
   * The player's characteristic increases, by order with unknown ones last,
   * then in stat-line order.
   */
  async listCharacteristicAdvancements(
    playerId: number,
  ): Promise<PlayerCharacteristicAdvancementRow[]> {
    const rows = await this.db
      .select({
        characteristic: playerAdvancements.characteristic,
        advancementOrder: playerAdvancements.advancementOrder,
        orderConfirmed: playerAdvancements.orderConfirmed,
      })
      .from(playerAdvancements)
      .where(
        and(
          eq(playerAdvancements.playerId, playerId),
          eq(playerAdvancements.source, 'characteristic'),
          eq(playerAdvancements.removed, false),
        ),
      )
      .orderBy(
        asc(playerAdvancements.advancementOrder),
        asc(playerAdvancements.characteristic),
        asc(playerAdvancements.id),
      );
    return rows.flatMap((row) =>
      row.characteristic === null
        ? []
        : [{ ...row, characteristic: row.characteristic }],
    );
  }
}
