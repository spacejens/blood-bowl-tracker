import type { Db, DbOrTx } from '@blood-bowl-tracker/db';
import {
  DB,
  GAME_EVENT_SUBSCRIBER_NAME_MAX_LENGTH,
} from '@blood-bowl-tracker/db';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Inject, Injectable, Logger } from '@nestjs/common';

import { GameEventParserService } from '../game-event-parser.service';
import type { StoredGameEvent } from '../game-event-schema';
import { GameEventCursorService } from './game-event-cursor.service';
import { GameEventGiveUpService } from './game-event-give-up.service';
import { GameEventReaderService } from './game-event-reader.service';
import {
  GameEventRetryStateService,
  MAX_HANDLER_ATTEMPTS,
} from './game-event-retry-state.service';
import type { GameEventSubscriber } from './game-event-subscriber';
import { GAME_EVENT_SUBSCRIBERS } from './game-event-subscriber';
import { GameEventSubscriberLockService } from './game-event-subscriber-lock.service';
import { PoisonGameEventService } from './poison-game-event.service';

export const MAX_EVENTS_PER_POLL = 50;

type Step = 'delivered' | 'idle';

/**
 * Delivers outbox events to every registered subscriber, in `(tx_id, id)`
 * order and at least once, and only events whose transactions have finished
 * (see GameEventReaderService). Each subscriber is independent: its own cursor, its own
 * advisory lock, its own retries, so one failing or slow subscriber never
 * holds up another.
 *
 * Each event is delivered in its own transaction, which first takes the
 * subscriber's transaction-scoped advisory lock. Another machine, or another
 * app hosting the same subscriber, finds the lock taken and skips the
 * subscriber for that poll. The cursor moves in the same transaction, after
 * the handler returns, so a crash re-delivers the event. Handler writes run
 * on their own connections, so subscribers must be idempotent on their data.
 *
 * A poison event is reported inside that same transaction, after its row is
 * claimed, so the transaction stays open while the reporter runs. If the
 * transaction then fails, the claim rolls back and the next poll reports it
 * again.
 *
 * The host app calls `pollAll` on every tick of its own schedule, with no
 * overlap guard of its own. A subscriber whose previous poll is still running
 * is skipped, so a slow handler delays only its own subscriber, and not the
 * backoff count either. While it runs it keeps one pooled connection for its
 * open transaction, and the handler needs its own connection too, so the
 * number of concurrent subscribers must stay well below the pool size.
 *
 * Retry state is in memory and per machine. A give-up is recorded in
 * game_event_give_ups in the same transaction that moves the cursor; if
 * recording it or the cursor advance fails, the event gets a fresh set of
 * attempts on the next poll.
 */
@Injectable()
export class GameEventDispatcherService {
  private readonly logger = new Logger(GameEventDispatcherService.name);
  private readonly busy = new Set<string>();

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(GAME_EVENT_SUBSCRIBERS)
    private readonly subscribers: GameEventSubscriber[],
    private readonly locks: GameEventSubscriberLockService,
    private readonly cursors: GameEventCursorService,
    private readonly reader: GameEventReaderService,
    private readonly parser: GameEventParserService,
    private readonly poison: PoisonGameEventService,
    private readonly retries: GameEventRetryStateService,
    private readonly giveUps: GameEventGiveUpService,
    private readonly errorLog: ErrorLogService,
  ) {
    const names = new Set<string>();
    for (const subscriber of subscribers) {
      // Postgres counts a varchar's length in characters (code points).
      const length = Array.from(subscriber.name).length;
      if (length === 0 || length > GAME_EVENT_SUBSCRIBER_NAME_MAX_LENGTH) {
        throw new Error(
          `Game event subscriber name '${subscriber.name}' must be 1 to ${GAME_EVENT_SUBSCRIBER_NAME_MAX_LENGTH} characters long`,
        );
      }
      if (names.has(subscriber.name)) {
        throw new Error(
          `Duplicate game event subscriber name '${subscriber.name}'`,
        );
      }
      if (subscriber.eventTypes.length === 0) {
        throw new Error(
          `Game event subscriber '${subscriber.name}' lists no event types`,
        );
      }
      names.add(subscriber.name);
    }
  }

  /**
   * Polls every subscriber concurrently; never rejects. A subscriber whose
   * previous poll is still running is skipped, so this is safe to call on
   * every host tick and resolves once the polls it started have finished.
   */
  async pollAll(): Promise<void> {
    await Promise.all(this.subscribers.map((s) => this.poll(s)));
  }

  private async poll(subscriber: GameEventSubscriber): Promise<void> {
    if (this.busy.has(subscriber.name)) {
      return;
    }
    this.busy.add(subscriber.name);
    try {
      for (let i = 0; i < MAX_EVENTS_PER_POLL; i++) {
        if ((await this.step(subscriber)) !== 'delivered') {
          return;
        }
      }
    } finally {
      this.busy.delete(subscriber.name);
    }
  }

  private async step(subscriber: GameEventSubscriber): Promise<Step> {
    try {
      return await this.db.transaction(async (tx) => {
        if (!(await this.locks.tryLock(tx, subscriber.name))) {
          return 'idle';
        }
        const after = await this.cursors.read(tx, subscriber.name);
        const row = await this.reader.next(tx, {
          after,
          eventTypes: subscriber.eventTypes,
        });
        if (row === undefined) {
          return 'idle';
        }
        const parsed = this.parser.parse(row);
        if (!parsed.ok) {
          await this.poison.handle(tx, { row, reason: parsed.reason });
        } else if (!(await this.deliver(tx, subscriber, parsed.event))) {
          return 'idle';
        }
        await this.cursors.advance(tx, subscriber.name, {
          txId: row.txId,
          eventId: row.id,
        });
        return 'delivered';
      });
    } catch (error) {
      this.errorLog.logError(
        this.logger,
        `Failed to poll game events for subscriber ${subscriber.name}`,
        error,
      );
      return 'idle';
    }
  }

  /**
   * True when the cursor may move past the event: handled, or given up on.
   * A give-up is recorded in `tx`, so it commits with the cursor advance; if
   * recording fails, the transaction rolls back and the event gets a fresh
   * set of attempts.
   */
  private async deliver(
    tx: DbOrTx,
    subscriber: GameEventSubscriber,
    event: StoredGameEvent,
  ): Promise<boolean> {
    if (this.retries.shouldWait(subscriber.name, event.id)) {
      return false;
    }
    let failure: unknown;
    try {
      await subscriber.handle(event);
      this.retries.clear(subscriber.name);
      return true;
    } catch (error) {
      failure = error;
    }
    if (this.retries.recordFailure(subscriber.name, event.id) === 'retry') {
      this.errorLog.logWarn(
        this.logger,
        `Subscriber ${subscriber.name} failed on game event ${event.id}; retrying`,
        failure,
      );
      return false;
    }
    this.errorLog.logError(
      this.logger,
      `Subscriber ${subscriber.name} gave up on game event ${event.id} after ${MAX_HANDLER_ATTEMPTS} attempts`,
      failure,
    );
    await this.giveUps.record(tx, {
      subscriber: subscriber.name,
      eventId: event.id,
      attempts: MAX_HANDLER_ATTEMPTS,
      error: failure,
    });
    return true;
  }
}
