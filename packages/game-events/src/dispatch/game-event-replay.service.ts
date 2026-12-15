import type { Db, DbOrTx } from '@blood-bowl-tracker/db';
import {
  and,
  DB,
  eq,
  gameEventGiveUps,
  gameEvents,
  isNull,
  sql,
} from '@blood-bowl-tracker/db';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Inject, Injectable, Logger } from '@nestjs/common';

import { GameEventParserService } from '../game-event-parser.service';
import { GameEventGiveUpService } from './game-event-give-up.service';
import type { GameEventSubscriber } from './game-event-subscriber';
import { GAME_EVENT_SUBSCRIBERS } from './game-event-subscriber';

/**
 * How long a replay waits for the give-up's row lock, in milliseconds. A wait
 * holds a pooled connection, so it is bounded: a replay that cannot get the
 * lock in time reports `busy` instead of queueing behind a slow handler.
 */
export const REPLAY_LOCK_TIMEOUT_MS = 5000;

/**
 * How many replays one service instance runs at once. Each replay holds a
 * pooled connection for its whole transaction while its handler queries the
 * database through the pool on another, so unbounded replays could take every
 * connection and leave the handlers' queries waiting with no limit. Beyond
 * the cap a replay reports `busy` without taking a connection.
 */
export const MAX_CONCURRENT_REPLAYS = 2;

/** Postgres' SQLSTATE for `lock_not_available`, raised when `lock_timeout` expires. */
const LOCK_NOT_AVAILABLE = '55P03';

/** How many `.cause` links to follow when classifying a caught error. */
const MAX_CAUSE_UNWRAP_DEPTH = 3;

/** What replaying one give-up did. */
export type GameEventReplayOutcome =
  | { kind: 'replayed'; subscriber: string; eventId: number }
  | {
      kind: 'failed';
      subscriber: string;
      eventId: number;
      errorMessage: string;
    }
  | { kind: 'unknown-subscriber'; subscriber: string; eventId: number }
  | {
      kind: 'unparseable-event';
      subscriber: string;
      eventId: number;
      reason: string;
    }
  | { kind: 'already-resolved' }
  /**
   * Another replay of this give-up held the lock for longer than the wait,
   * or `MAX_CONCURRENT_REPLAYS` replays were already running.
   */
  | { kind: 'busy' };

/**
 * Delivers a given-up event again to the subscriber that gave up on it, once,
 * for an admin who has fixed the cause. Runs in one transaction that first
 * row-locks the open give-up, which serializes replay attempts: a concurrent
 * replay of the same give-up waits, for at most `REPLAY_LOCK_TIMEOUT_MS`
 * (`SET LOCAL`, so the setting ends with the transaction), and reports `busy`
 * if it times out. After the first replay's resolution commits, a waiting
 * replay finds the give-up resolved and delivers nothing; if the first replay
 * failed, the give-up is still open and the waiting replay delivers again.
 *
 * The handler is called exactly once, without an origin context, as the
 * dispatcher calls it; there is no retry loop. When it returns, the give-up
 * is resolved as `retried` in the same transaction. When it throws, the
 * transaction commits having written nothing, so the give-up stays open,
 * and the error is logged and reported. A repeated failure adds no row: the
 * give-up for this subscriber and event already exists.
 *
 * The subscriber's cursor is never read or moved and its advisory lock is not
 * taken: handlers are idempotent, so overlapping the dispatcher's delivery
 * of a newer event is no different from two machines delivering at once.
 * While the handler runs, this transaction keeps one pooled connection and
 * the handler uses its own, as in the dispatcher, whose subscribers use the
 * same pattern. Replays are therefore capped at `MAX_CONCURRENT_REPLAYS` per
 * service instance (a further replay reports `busy` at once, before opening a
 * transaction), which keeps the replays' share of the pool small and so
 * bounds pool starvation.
 */
@Injectable()
export class GameEventReplayService {
  private readonly logger = new Logger(GameEventReplayService.name);
  private inFlight = 0;

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(GAME_EVENT_SUBSCRIBERS)
    private readonly subscribers: GameEventSubscriber[],
    private readonly parser: GameEventParserService,
    private readonly giveUps: GameEventGiveUpService,
    private readonly errorLog: ErrorLogService,
  ) {}

  async replay(giveUpId: number): Promise<GameEventReplayOutcome> {
    if (this.inFlight >= MAX_CONCURRENT_REPLAYS) {
      return { kind: 'busy' };
    }
    this.inFlight++;
    try {
      return await this.db.transaction((tx) => this.replayIn(tx, giveUpId));
    } catch (error) {
      // The driver rethrows a statement error from the transaction even when
      // the callback caught it, so the timeout is classified out here.
      if (this.isLockTimeout(error)) {
        return { kind: 'busy' };
      }
      throw error;
    } finally {
      this.inFlight--;
    }
  }

  private async replayIn(
    tx: DbOrTx,
    giveUpId: number,
  ): Promise<GameEventReplayOutcome> {
    await tx.execute(
      sql.raw(`SET LOCAL lock_timeout = '${REPLAY_LOCK_TIMEOUT_MS}ms'`),
    );
    const rows = await tx
      .select({ giveUp: gameEventGiveUps, event: gameEvents })
      .from(gameEventGiveUps)
      .innerJoin(gameEvents, eq(gameEvents.id, gameEventGiveUps.eventId))
      .where(
        and(
          eq(gameEventGiveUps.id, giveUpId),
          isNull(gameEventGiveUps.resolvedAt),
        ),
      )
      .for('update', { of: gameEventGiveUps });
    const locked = rows.at(0);
    if (locked === undefined) {
      return { kind: 'already-resolved' };
    }
    const target = {
      subscriber: locked.giveUp.subscriber,
      eventId: locked.giveUp.eventId,
    };
    const subscriber = this.subscribers.find(
      (candidate) => candidate.name === target.subscriber,
    );
    if (subscriber === undefined) {
      return { kind: 'unknown-subscriber', ...target };
    }
    const parsed = this.parser.parse(locked.event);
    if (!parsed.ok) {
      return { kind: 'unparseable-event', ...target, reason: parsed.reason };
    }
    try {
      await subscriber.handle(parsed.event);
    } catch (error) {
      this.errorLog.logError(
        this.logger,
        `Replay of game event ${target.eventId} to subscriber ${target.subscriber} failed`,
        error,
      );
      return {
        kind: 'failed',
        ...target,
        errorMessage: error instanceof Error ? error.message : String(error),
      };
    }
    await this.giveUps.resolve(giveUpId, 'retried', tx);
    return { kind: 'replayed', ...target };
  }

  /**
   * True when the error is the lock wait timing out. drizzle wraps driver
   * errors in a `DrizzleQueryError` that carries the driver's error, with its
   * SQLSTATE `code`, only as `.cause`.
   */
  private isLockTimeout(error: unknown): boolean {
    let candidate: unknown = error;
    for (let depth = 0; depth <= MAX_CAUSE_UNWRAP_DEPTH; depth++) {
      const typed = candidate as
        { code?: unknown; cause?: unknown } | null | undefined;
      if (typed?.code === LOCK_NOT_AVAILABLE) {
        return true;
      }
      if (typeof typed !== 'object' || typed === null || !('cause' in typed)) {
        return false;
      }
      candidate = typed.cause;
    }
    return false;
  }
}
