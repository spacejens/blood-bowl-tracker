import type { DbOrTx } from '@blood-bowl-tracker/db';
import { eq, gameEventCursors, sql } from '@blood-bowl-tracker/db';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Injectable, Logger } from '@nestjs/common';

import type { GameEventPosition } from './game-event-position';
import { GameEventReaderService } from './game-event-reader.service';

@Injectable()
export class GameEventCursorService {
  private readonly logger = new Logger(GameEventCursorService.name);
  private readonly warnedAhead = new Set<string>();

  constructor(
    private readonly reader: GameEventReaderService,
    private readonly errorLog: ErrorLogService,
  ) {}

  /**
   * The subscriber's position. A subscriber seen for the first time starts at
   * the reader's current end (the last event of a finished transaction), so
   * it never replays events published before it existed, but still gets
   * those of transactions open at that moment. Called under the subscriber's
   * lock, so no other session creates the same row concurrently.
   *
   * Positions are cluster-bound: a stored cursor at or past this cluster's
   * snapshot horizon (`pg_snapshot_xmax`) came from another cluster, so
   * nothing would ever be delivered. That is logged once per subscriber per
   * process; delivery is unchanged.
   */
  async read(tx: DbOrTx, subscriber: string): Promise<GameEventPosition> {
    const cursor = (
      await tx
        .select({
          txId: gameEventCursors.lastTxId,
          eventId: gameEventCursors.lastEventId,
          ahead: sql<boolean>`${gameEventCursors.lastTxId} >= pg_snapshot_xmax(pg_current_snapshot())`,
        })
        .from(gameEventCursors)
        .where(eq(gameEventCursors.subscriber, subscriber))
    ).at(0);
    if (cursor !== undefined) {
      if (cursor.ahead) {
        this.reportAhead(subscriber);
      }
      return { txId: cursor.txId, eventId: cursor.eventId };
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

  private reportAhead(subscriber: string): void {
    if (this.warnedAhead.has(subscriber)) {
      return;
    }
    this.warnedAhead.add(subscriber);
    this.errorLog.logError(
      this.logger,
      `Game event cursor of subscriber '${subscriber}' is ahead of this database cluster, ` +
        'so it will receive no events: positions are cluster-bound and must be rebased after restoring a dump from another cluster',
      new Error('game event cursor ahead of the cluster'),
    );
  }
}
