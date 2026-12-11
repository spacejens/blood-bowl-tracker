import type { DbOrTx } from '@blood-bowl-tracker/db';
import { eq, gameEventCursors, gameEvents, max } from '@blood-bowl-tracker/db';
import { Injectable } from '@nestjs/common';

@Injectable()
export class GameEventCursorService {
  /**
   * The subscriber's position. A subscriber seen for the first time starts at
   * the current end of the outbox, so it never replays events published
   * before it existed. Called under the subscriber's lock, so no other
   * session creates the same row concurrently.
   */
  async read(tx: DbOrTx, subscriber: string): Promise<number> {
    const [cursor] = await tx
      .select({ lastEventId: gameEventCursors.lastEventId })
      .from(gameEventCursors)
      .where(eq(gameEventCursors.subscriber, subscriber));
    if (cursor !== undefined) {
      return cursor.lastEventId;
    }
    const [end] = await tx
      .select({ maxId: max(gameEvents.id) })
      .from(gameEvents);
    const lastEventId = end?.maxId ?? 0;
    await tx.insert(gameEventCursors).values({ subscriber, lastEventId });
    return lastEventId;
  }

  async advance(
    tx: DbOrTx,
    subscriber: string,
    eventId: number,
  ): Promise<void> {
    await tx
      .update(gameEventCursors)
      .set({ lastEventId: eventId })
      .where(eq(gameEventCursors.subscriber, subscriber));
  }
}
