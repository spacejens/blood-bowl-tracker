import type { DbOrTx, GameEventRow, SQL } from '@blood-bowl-tracker/db';
import {
  and,
  asc,
  desc,
  gameEvents,
  inArray,
  sql,
} from '@blood-bowl-tracker/db';
import type { GameEventType } from '@blood-bowl-tracker/domain-enums';
import { Injectable } from '@nestjs/common';

import type { GameEventPosition } from './game-event-position';
import { START_OF_GAME_EVENTS } from './game-event-position';

/**
 * Reads the outbox in delivery order, `(tx_id, id)`, and only up to the
 * horizon: events whose transaction id is below the oldest transaction still
 * running (`pg_snapshot_xmin(pg_current_snapshot())`). Every such
 * transaction has committed or aborted, and every transaction still to
 * commit has a higher id, so nothing can later appear before an event below
 * the horizon. Ordering by `id` alone would not be safe: serial ids are
 * drawn at insert, so a lower id can commit after a higher one.
 */
@Injectable()
export class GameEventReaderService {
  /**
   * The first wanted event after `after`, among events below the horizon,
   * if any.
   */
  async next(
    tx: DbOrTx,
    query: { after: GameEventPosition; eventTypes: readonly GameEventType[] },
  ): Promise<GameEventRow | undefined> {
    const { after } = query;
    const [row] = await tx
      .select()
      .from(gameEvents)
      .where(
        and(
          sql`(${gameEvents.txId}, ${gameEvents.id}) > (${after.txId}::xid8, ${after.eventId})`,
          this.belowHorizon(),
          inArray(gameEvents.type, [...query.eventTypes]),
        ),
      )
      .orderBy(asc(gameEvents.txId), asc(gameEvents.id))
      .limit(1);
    return row;
  }

  /**
   * The position of the last event below the horizon, or the start when
   * there is none: where a new subscriber begins, so it skips every
   * finished event yet still gets those of transactions open right now.
   */
  async end(tx: DbOrTx): Promise<GameEventPosition> {
    const last = (
      await tx
        .select({ txId: gameEvents.txId, eventId: gameEvents.id })
        .from(gameEvents)
        .where(this.belowHorizon())
        .orderBy(desc(gameEvents.txId), desc(gameEvents.id))
        .limit(1)
    ).at(0);
    return last ?? START_OF_GAME_EVENTS;
  }

  private belowHorizon(): SQL {
    return sql`${gameEvents.txId} < pg_snapshot_xmin(pg_current_snapshot())`;
  }
}
