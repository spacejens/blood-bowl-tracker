import type {
  GameEventOrigin,
  GameEventType,
} from '@blood-bowl-tracker/domain-enums';

import type { StoredGameEvent } from '../game-event-schema';

export interface GameEventSubscriber {
  /** Unique across every app sharing the database; names its cursor and lock. */
  readonly name: string;
  readonly eventTypes: readonly GameEventType[];
  /** Must be idempotent: an event can be delivered more than once. */
  handle(event: StoredGameEvent): Promise<void>;
}

export interface PoisonGameEvent {
  id: number;
  type: GameEventType;
  origin: GameEventOrigin;
  payload: unknown;
  reason: string;
}

export interface PoisonGameEventReporter {
  /** Best-effort; may reject, which the dispatcher logs and ignores. */
  report(event: PoisonGameEvent): Promise<void>;
}

export const GAME_EVENT_SUBSCRIBERS = Symbol('GAME_EVENT_SUBSCRIBERS');
export const POISON_GAME_EVENT_REPORTER = Symbol('POISON_GAME_EVENT_REPORTER');

/**
 * Class id of every subscriber's transaction-scoped advisory lock; the object
 * id is `hashtext(name)`. Distinct from leader election (4242/1) and the
 * migration lock (4242/2).
 */
export const GAME_EVENT_LOCK_CLASS_ID = 4243;
