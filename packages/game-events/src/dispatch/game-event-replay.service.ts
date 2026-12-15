import type { Db, DbOrTx } from '@blood-bowl-tracker/db';
import {
  and,
  DB,
  eq,
  gameEventGiveUps,
  gameEvents,
  isNull,
  LockNotAvailableClassifierService,
  sql,
} from '@blood-bowl-tracker/db';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Inject, Injectable, Logger } from '@nestjs/common';

import { GameEventParserService } from '../game-event-parser.service';
import {
  GAME_EVENT_GIVE_UP_LOCK_TIMEOUT_MS,
  GameEventGiveUpService,
} from './game-event-give-up.service';
import type { GameEventSubscriber } from './game-event-subscriber';
import { GAME_EVENT_SUBSCRIBERS } from './game-event-subscriber';

/**
 * How many replays one service instance runs at once. Each replay holds a
 * pooled connection for its whole transaction while its handler queries the
 * database through the pool on another, so unbounded replays could take every
 * connection and leave the handlers' queries waiting with no limit. Beyond
 * the cap a replay reports `busy` without taking a connection.
 */
export const MAX_CONCURRENT_REPLAYS = 2;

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
 * replay of the same give-up waits, for at most `GAME_EVENT_GIVE_UP_LOCK_TIMEOUT_MS`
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
 * transaction), which bounds the pooled connections replays use.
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
    private readonly lockClassifier: LockNotAvailableClassifierService,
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
      if (this.lockClassifier.isLockNotAvailable(error)) {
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
      sql.raw(
        `SET LOCAL lock_timeout = '${GAME_EVENT_GIVE_UP_LOCK_TIMEOUT_MS}ms'`,
      ),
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
}
