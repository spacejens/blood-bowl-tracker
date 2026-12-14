import type { Db } from '@blood-bowl-tracker/db';
import {
  and,
  DB,
  eq,
  gameEventGiveUps,
  gameEvents,
  isNull,
} from '@blood-bowl-tracker/db';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Inject, Injectable, Logger } from '@nestjs/common';

import { GameEventParserService } from '../game-event-parser.service';
import { GameEventGiveUpService } from './game-event-give-up.service';
import type { GameEventSubscriber } from './game-event-subscriber';
import { GAME_EVENT_SUBSCRIBERS } from './game-event-subscriber';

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
  | { kind: 'already-resolved' };

/**
 * Delivers a given-up event again to the subscriber that gave up on it, once,
 * for an admin who has fixed the cause. Runs in one transaction that first
 * row-locks the open give-up, so a concurrent replay of the same give-up
 * waits and then finds it resolved.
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
 * the handler uses its own, as in the dispatcher.
 */
@Injectable()
export class GameEventReplayService {
  private readonly logger = new Logger(GameEventReplayService.name);

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(GAME_EVENT_SUBSCRIBERS)
    private readonly subscribers: GameEventSubscriber[],
    private readonly parser: GameEventParserService,
    private readonly giveUps: GameEventGiveUpService,
    private readonly errorLog: ErrorLogService,
  ) {}

  async replay(giveUpId: number): Promise<GameEventReplayOutcome> {
    return this.db.transaction(async (tx) => {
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
    });
  }
}
