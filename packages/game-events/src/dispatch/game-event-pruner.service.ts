import type { Db, DbOrTx } from '@blood-bowl-tracker/db';
import {
  and,
  asc,
  DB,
  gameEventCursors,
  gameEventGiveUps,
  gameEvents,
  inArray,
  isNotNull,
  isNull,
  sql,
} from '@blood-bowl-tracker/db';
import { Inject, Injectable } from '@nestjs/common';

import type { GameEventPosition } from './game-event-position';
import { GameEventReaderService } from './game-event-reader.service';
import type { GameEventSubscriber } from './game-event-subscriber';
import { GAME_EVENT_SUBSCRIBERS } from './game-event-subscriber';

/** How many events one pruning transaction deletes at most. */
export const PRUNE_BATCH_SIZE = 1000;

/** Events younger than this many days are always kept. */
export const GAME_EVENT_RETENTION_DAYS = 30;

/**
 * Deletes outbox events no registered subscriber can still need. The
 * cut-off is the lowest cursor among this app's registered subscribers;
 * cursor rows of subscribers no longer in code are ignored. Pruning counts
 * only this app's subscribers, so an app that prunes must register every
 * subscriber sharing the database.
 *
 * An event is deleted only when it is at or before the cut-off, below the
 * horizon, older than `GAME_EVENT_RETENTION_DAYS`, not poison, has no
 * unresolved give-up, and is not the newest event below the horizon (where
 * a new subscriber starts). Resolved give-ups of a deleted event are
 * deleted first, in the same transaction.
 */
@Injectable()
export class GameEventPrunerService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(GAME_EVENT_SUBSCRIBERS)
    private readonly subscribers: GameEventSubscriber[],
    private readonly reader: GameEventReaderService,
  ) {}

  /**
   * Prunes in batches, each in its own transaction, and returns how many
   * events were deleted. A failing batch rolls back and throws; batches
   * already committed stay deleted.
   */
  async prune(): Promise<number> {
    const cutOff = await this.cutOff();
    if (cutOff === undefined) {
      return 0;
    }
    let total = 0;
    let deleted: number;
    do {
      deleted = await this.db.transaction((tx) => this.pruneBatch(tx, cutOff));
      total += deleted;
    } while (deleted === PRUNE_BATCH_SIZE);
    return total;
  }

  /**
   * The lowest cursor among the registered subscribers, or undefined when
   * there are none or one has no cursor yet.
   */
  private async cutOff(): Promise<GameEventPosition | undefined> {
    const names = this.subscribers.map((subscriber) => subscriber.name);
    if (names.length === 0) {
      return undefined;
    }
    const cursors = await this.db
      .select({
        txId: gameEventCursors.lastTxId,
        eventId: gameEventCursors.lastEventId,
      })
      .from(gameEventCursors)
      .where(inArray(gameEventCursors.subscriber, names))
      .orderBy(
        asc(gameEventCursors.lastTxId),
        asc(gameEventCursors.lastEventId),
      );
    return cursors.length < names.length ? undefined : cursors[0];
  }

  private async pruneBatch(
    tx: DbOrTx,
    cutOff: GameEventPosition,
  ): Promise<number> {
    const end = await this.reader.end(tx);
    const position = sql`(${gameEvents.txId}, ${gameEvents.id})`;
    const selected = await tx
      .select({ id: gameEvents.id })
      .from(gameEvents)
      .where(
        and(
          sql`${position} <= (${cutOff.txId}::xid8, ${cutOff.eventId})`,
          sql`${position} < (${end.txId}::xid8, ${end.eventId})`,
          sql`${gameEvents.txId} < pg_snapshot_xmin(pg_current_snapshot())`,
          sql`${gameEvents.occurredAt} < now() - make_interval(days => ${GAME_EVENT_RETENTION_DAYS})`,
          isNull(gameEvents.poisonReportedAt),
          sql`not exists (select 1 from ${gameEventGiveUps} where ${gameEventGiveUps.eventId} = ${gameEvents.id} and ${gameEventGiveUps.resolvedAt} is null)`,
        ),
      )
      .orderBy(asc(gameEvents.txId), asc(gameEvents.id))
      .limit(PRUNE_BATCH_SIZE);
    const ids = selected.map((row) => row.id);
    if (ids.length === 0) {
      return 0;
    }
    // A give-up recorded concurrently is unresolved and survives this
    // delete; the restricting foreign key then fails the event delete, the
    // transaction rolls back, and the next run tries again.
    await tx
      .delete(gameEventGiveUps)
      .where(
        and(
          inArray(gameEventGiveUps.eventId, ids),
          isNotNull(gameEventGiveUps.resolvedAt),
        ),
      );
    const deleted = await tx
      .delete(gameEvents)
      .where(inArray(gameEvents.id, ids))
      .returning({ id: gameEvents.id });
    return deleted.length;
  }
}
