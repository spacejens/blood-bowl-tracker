import type { Db, DbOrTx, GameEventGiveUp } from '@blood-bowl-tracker/db';
import {
  and,
  asc,
  DB,
  eq,
  gameEventGiveUps,
  gameEvents,
  getTableColumns,
  isNull,
  LockNotAvailableClassifierService,
  sql,
} from '@blood-bowl-tracker/db';
import type {
  GameEventGiveUpResolution,
  GameEventOrigin,
  GameEventType,
} from '@blood-bowl-tracker/domain-enums';
import { Inject, Injectable } from '@nestjs/common';

/** The longest error message a give-up keeps, in characters. */
export const GAME_EVENT_GIVE_UP_ERROR_MAX_LENGTH = 2000;

/**
 * How long an admin action waits for a give-up's row lock, in milliseconds.
 * A replay or dismissal that cannot get the lock in time reports `busy`, so
 * a wait behind a slow handler cannot go on indefinitely.
 */
export const GAME_EVENT_GIVE_UP_LOCK_TIMEOUT_MS = 5000;

/** What the dispatcher knows when it gives up on an event for a subscriber. */
export interface NewGameEventGiveUp {
  subscriber: string;
  eventId: number;
  /** How many times the handler ran. */
  attempts: number;
  /** What the last attempt threw. Only its message is kept. */
  error: unknown;
}

/** A give-up `resolve` just resolved: who gave up on which event. */
export type ResolvedGameEventGiveUp = Pick<
  GameEventGiveUp,
  'id' | 'subscriber' | 'eventId'
>;

/** What `resolveBounded` did. */
export type BoundedResolveOutcome =
  | { kind: 'resolved'; giveUp: ResolvedGameEventGiveUp }
  /** There is no such give-up, or it is already resolved. */
  | { kind: 'not-open' }
  /** The give-up's row lock stayed held for longer than the wait. */
  | { kind: 'busy' };

/** An open give-up with the details of the event it is about. */
export interface UnresolvedGameEventGiveUp extends GameEventGiveUp {
  eventType: GameEventType;
  eventOrigin: GameEventOrigin;
  eventOccurredAt: Date;
}

/**
 * The durable record of deliveries a subscriber gave up on
 * (`game_events.game_event_give_ups`). The dispatcher records a give-up in
 * the transaction that moves the cursor past the event. Admin tooling lists
 * the open give-ups, and resolves each one, once, as retried or dismissed;
 * `GameEventReplayService` resolves one as retried by delivering it again.
 */
@Injectable()
export class GameEventGiveUpService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly lockClassifier: LockNotAvailableClassifierService,
  ) {}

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
   * Marks an open give-up resolved now and returns who gave up on which
   * event. Returns undefined, changing nothing, when there is no such
   * give-up or it is already resolved.
   */
  async resolve(
    giveUpId: number,
    resolution: GameEventGiveUpResolution,
    tx: DbOrTx = this.db,
  ): Promise<ResolvedGameEventGiveUp | undefined> {
    const resolved = await tx
      .update(gameEventGiveUps)
      .set({ resolvedAt: sql`now()`, resolution })
      .where(
        and(
          eq(gameEventGiveUps.id, giveUpId),
          isNull(gameEventGiveUps.resolvedAt),
        ),
      )
      .returning({
        id: gameEventGiveUps.id,
        subscriber: gameEventGiveUps.subscriber,
        eventId: gameEventGiveUps.eventId,
      });
    return resolved.at(0);
  }

  /**
   * Like `resolve`, in a transaction of its own that waits for the give-up's
   * row lock for at most `GAME_EVENT_GIVE_UP_LOCK_TIMEOUT_MS` (`SET LOCAL`, so
   * the setting ends with the transaction), and reports `busy` when the wait
   * times out. The driver rethrows a statement error from the transaction,
   * so the timeout is classified out here.
   */
  async resolveBounded(
    giveUpId: number,
    resolution: GameEventGiveUpResolution,
  ): Promise<BoundedResolveOutcome> {
    try {
      const resolved = await this.db.transaction(async (tx) => {
        await tx.execute(
          sql.raw(
            `SET LOCAL lock_timeout = '${GAME_EVENT_GIVE_UP_LOCK_TIMEOUT_MS}ms'`,
          ),
        );
        return this.resolve(giveUpId, resolution, tx);
      });
      return resolved === undefined
        ? { kind: 'not-open' }
        : { kind: 'resolved', giveUp: resolved };
    } catch (error) {
      if (this.lockClassifier.isLockNotAvailable(error)) {
        return { kind: 'busy' };
      }
      throw error;
    }
  }

  /** Every give-up not yet resolved, with its event's details, oldest first. */
  async listUnresolved(): Promise<UnresolvedGameEventGiveUp[]> {
    return this.db
      .select({
        ...getTableColumns(gameEventGiveUps),
        eventType: gameEvents.type,
        eventOrigin: gameEvents.origin,
        eventOccurredAt: gameEvents.occurredAt,
      })
      .from(gameEventGiveUps)
      .innerJoin(gameEvents, eq(gameEvents.id, gameEventGiveUps.eventId))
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
    return Array.from(storable)
      .slice(0, GAME_EVENT_GIVE_UP_ERROR_MAX_LENGTH)
      .join('');
  }
}
