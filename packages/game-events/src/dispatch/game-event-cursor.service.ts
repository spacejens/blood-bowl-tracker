import type { DbOrTx } from '@blood-bowl-tracker/db';
import { eq, gameEventCursors } from '@blood-bowl-tracker/db';
import { Injectable } from '@nestjs/common';

import type { GameEventPosition } from './game-event-position';
import { GameEventReaderService } from './game-event-reader.service';

@Injectable()
export class GameEventCursorService {
  constructor(private readonly reader: GameEventReaderService) {}

  /**
   * The subscriber's position. A subscriber seen for the first time starts at
   * the reader's current end (the last event of a finished transaction), so
   * it never replays events published before it existed, but still gets
   * those of transactions open at that moment. Called under the subscriber's
   * lock, so no other session creates the same row concurrently.
   */
  async read(tx: DbOrTx, subscriber: string): Promise<GameEventPosition> {
    const [cursor] = await tx
      .select({
        txId: gameEventCursors.lastTxId,
        eventId: gameEventCursors.lastEventId,
      })
      .from(gameEventCursors)
      .where(eq(gameEventCursors.subscriber, subscriber));
    if (cursor !== undefined) {
      return cursor;
    }
    const start = await this.reader.end(tx);
    await tx.insert(gameEventCursors).values({
      subscriber,
      lastTxId: start.txId,
      lastEventId: start.eventId,
    });
    return start;
  }

  async advance(
    tx: DbOrTx,
    subscriber: string,
    position: GameEventPosition,
  ): Promise<void> {
    await tx
      .update(gameEventCursors)
      .set({ lastTxId: position.txId, lastEventId: position.eventId })
      .where(eq(gameEventCursors.subscriber, subscriber));
  }
}
