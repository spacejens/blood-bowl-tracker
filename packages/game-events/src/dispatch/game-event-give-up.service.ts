import type { Db, DbOrTx, GameEventGiveUp } from '@blood-bowl-tracker/db';
import {
  and,
  asc,
  DB,
  eq,
  gameEventGiveUps,
  isNull,
  sql,
} from '@blood-bowl-tracker/db';
import type { GameEventGiveUpResolution } from '@blood-bowl-tracker/domain-enums';
import { Inject, Injectable } from '@nestjs/common';

/** The longest error message a give-up keeps, in characters. */
export const GAME_EVENT_GIVE_UP_ERROR_MAX_LENGTH = 2000;

/** What the dispatcher knows when it gives up on an event for a subscriber. */
export interface NewGameEventGiveUp {
  subscriber: string;
  eventId: number;
  /** How many times the handler ran. */
  attempts: number;
  /** What the last attempt threw. Only its message is kept. */
  error: unknown;
}

/**
 * The durable record of deliveries a subscriber gave up on
 * (`game_events.game_event_give_ups`). The dispatcher records a give-up in
 * the transaction that moves the cursor past the event. Later tooling lists
 * the open give-ups and resolves each one, once, as retried or dismissed.
 */
@Injectable()
export class GameEventGiveUpService {
  constructor(@Inject(DB) private readonly db: Db) {}

  /**
   * Records a give-up in `tx`. A give-up already recorded for the same
   * subscriber and event is left as it is. A failing insert throws, so the
   * caller's transaction rolls back.
   */
  async record(tx: DbOrTx, giveUp: NewGameEventGiveUp): Promise<void> {
    await tx
      .insert(gameEventGiveUps)
      .values({
        subscriber: giveUp.subscriber,
        eventId: giveUp.eventId,
        attempts: giveUp.attempts,
        lastError: this.lastError(giveUp.error),
      })
      .onConflictDoNothing({
        target: [gameEventGiveUps.subscriber, gameEventGiveUps.eventId],
      });
  }

  /**
   * Marks an open give-up resolved now. Returns false, changing nothing,
   * when there is no such give-up or it is already resolved.
   */
  async resolve(
    giveUpId: number,
    resolution: GameEventGiveUpResolution,
    tx: DbOrTx = this.db,
  ): Promise<boolean> {
    const resolved = await tx
      .update(gameEventGiveUps)
      .set({ resolvedAt: sql`now()`, resolution })
      .where(
        and(
          eq(gameEventGiveUps.id, giveUpId),
          isNull(gameEventGiveUps.resolvedAt),
        ),
      )
      .returning({ id: gameEventGiveUps.id });
    return resolved.length > 0;
  }

  /** Every give-up not yet resolved, oldest first. */
  async listUnresolved(): Promise<GameEventGiveUp[]> {
    return this.db
      .select()
      .from(gameEventGiveUps)
      .where(isNull(gameEventGiveUps.resolvedAt))
      .orderBy(asc(gameEventGiveUps.givenUpAt), asc(gameEventGiveUps.id));
  }

  /**
   * The error's message without NUL characters (a Postgres text column cannot
   * store them), cut to the limit without splitting a character.
   */
  private lastError(error: unknown): string {
    const message = error instanceof Error ? error.message : String(error);
    const storable = message.replaceAll('\u0000', '');
    return [...storable].slice(0, GAME_EVENT_GIVE_UP_ERROR_MAX_LENGTH).join('');
  }
}
