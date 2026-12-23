// Publishing: the module, the publisher, the origin context and its error.
export { GameEventOriginContextService } from './game-event-origin-context.service';
export { GameEventParserService } from './game-event-parser.service';
export { GameEventPublisherService } from './game-event-publisher.service';
export type { StoredGameEvent } from './game-event-schema';
export { GameEventsModule } from './game-events.module';
export { MissingGameEventOriginError } from './missing-game-event-origin-error';

// Dispatch: what a host app and its subscribers need.
export { GameEventDispatchModule } from './dispatch/game-event-dispatch.module';
export { GameEventDispatcherService } from './dispatch/game-event-dispatcher.service';
export type { UnresolvedGameEventGiveUp } from './dispatch/game-event-give-up.service';
export {
  GAME_EVENT_GIVE_UP_LOCK_TIMEOUT_MS,
  GameEventGiveUpService,
} from './dispatch/game-event-give-up.service';
export {
  GameEventPrunerService,
  PRUNE_BATCH_SIZE,
} from './dispatch/game-event-pruner.service';
export type { GameEventReplayOutcome } from './dispatch/game-event-replay.service';
export { GameEventReplayService } from './dispatch/game-event-replay.service';
export { MAX_HANDLER_ATTEMPTS } from './dispatch/game-event-retry-state.service';
export type {
  GameEventSubscriber,
  PoisonGameEvent,
  PoisonGameEventReporter,
} from './dispatch/game-event-subscriber';
export {
  GAME_EVENT_SUBSCRIBERS,
  POISON_GAME_EVENT_REPORTER,
} from './dispatch/game-event-subscriber';

// Dispatch internals, exported only so the real-Postgres game event e2e specs
// in packages/game-data can assemble these services from their parts with
// recording subscribers. Host apps use GameEventDispatchModule instead.
export { GameEventCursorService } from './dispatch/game-event-cursor.service';
export { GameEventReaderService } from './dispatch/game-event-reader.service';
export { GameEventRetryStateService } from './dispatch/game-event-retry-state.service';
export { GAME_EVENT_LOCK_CLASS_ID } from './dispatch/game-event-subscriber';
export { GameEventSubscriberLockService } from './dispatch/game-event-subscriber-lock.service';
export { PoisonGameEventService } from './dispatch/poison-game-event.service';
