import type { GameEventSubscriber } from '@blood-bowl-tracker/game-events';
import { GameEventDispatchModule } from '@blood-bowl-tracker/game-events';
import type { DynamicModule } from '@nestjs/common';
import { Injectable, Module } from '@nestjs/common';

@Injectable()
class StubGameEventSubscriber implements GameEventSubscriber {
  readonly name = 'stub';
  readonly eventTypes = ['era_ended'] as const;
  handle(): Promise<void> {
    return Promise.resolve();
  }
}

@Module({
  providers: [StubGameEventSubscriber],
  exports: [StubGameEventSubscriber],
})
class StubGameEventSubscriberModule {}

/**
 * The real, global `GameEventDispatchModule` with one do-nothing subscriber,
 * standing in for `AppModule`'s registration in module-composition specs of
 * feature modules that inject `GameEventGiveUpService` or
 * `GameEventReplayService`. Registering the bot's real subscribers would pull
 * the whole bounty settlement graph into those specs.
 */
export function stubGameEventDispatchModule(): DynamicModule {
  return GameEventDispatchModule.register({
    imports: [StubGameEventSubscriberModule],
    subscribers: [StubGameEventSubscriber],
  });
}
