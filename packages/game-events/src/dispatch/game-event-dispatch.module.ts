import { ErrorLogService } from '@blood-bowl-tracker/logging';
import type {
  DynamicModule,
  ModuleMetadata,
  Provider,
  Type,
} from '@nestjs/common';
import { Module } from '@nestjs/common';

import { GameEventsModule } from '../game-events.module';
import { GameEventCursorService } from './game-event-cursor.service';
import { GameEventDispatcherService } from './game-event-dispatcher.service';
import { GameEventGiveUpService } from './game-event-give-up.service';
import { GameEventPrunerService } from './game-event-pruner.service';
import { GameEventReaderService } from './game-event-reader.service';
import { GameEventReplayService } from './game-event-replay.service';
import { GameEventRetryStateService } from './game-event-retry-state.service';
import type {
  GameEventSubscriber,
  PoisonGameEventReporter,
} from './game-event-subscriber';
import {
  GAME_EVENT_SUBSCRIBERS,
  POISON_GAME_EVENT_REPORTER,
} from './game-event-subscriber';
import { GameEventSubscriberLockService } from './game-event-subscriber-lock.service';
import { PoisonGameEventService } from './poison-game-event.service';

export interface GameEventDispatchOptions {
  /** Modules exporting the subscribers and the reporter's dependencies. */
  imports: NonNullable<ModuleMetadata['imports']>;
  subscribers: Type<GameEventSubscriber>[];
  /** Hears about poison events; without one they are only logged. */
  poisonReporter?: Type<PoisonGameEventReporter>;
}

/**
 * Hosts the dispatcher in an app. The app lists its subscribers, which the
 * imported modules must export, and optionally the reporter that hears about
 * poison events. Needs packages/db's `DB` from the app's `@Global()`
 * `DbModule`. Also exports GameEventGiveUpService and GameEventReplayService,
 * for tooling that lists, replays and resolves given-up deliveries, and
 * GameEventPrunerService, which the app runs on its own schedule to delete
 * events no registered subscriber still needs.
 *
 * Global: an app registers it once, in its root module, and its feature
 * modules inject those services without importing it. Registering it a
 * second time would build a second dispatcher.
 */
@Module({})
export class GameEventDispatchModule {
  static register(options: GameEventDispatchOptions): DynamicModule {
    const reporterProviders: Provider[] =
      options.poisonReporter === undefined
        ? []
        : [
            options.poisonReporter,
            {
              provide: POISON_GAME_EVENT_REPORTER,
              useExisting: options.poisonReporter,
            },
          ];
    return {
      module: GameEventDispatchModule,
      global: true,
      imports: [GameEventsModule, ...options.imports],
      providers: [
        GameEventDispatcherService,
        GameEventSubscriberLockService,
        GameEventCursorService,
        GameEventReaderService,
        GameEventRetryStateService,
        GameEventGiveUpService,
        GameEventReplayService,
        GameEventPrunerService,
        PoisonGameEventService,
        ErrorLogService,
        ...reporterProviders,
        {
          provide: GAME_EVENT_SUBSCRIBERS,
          useFactory: (...subscribers: GameEventSubscriber[]) => subscribers,
          inject: options.subscribers,
        },
      ],
      exports: [
        GameEventDispatcherService,
        GameEventGiveUpService,
        GameEventReplayService,
        GameEventPrunerService,
      ],
    };
  }
}
