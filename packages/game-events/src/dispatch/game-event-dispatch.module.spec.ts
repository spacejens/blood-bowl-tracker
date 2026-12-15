import { DB, LockNotAvailableClassifierService } from '@blood-bowl-tracker/db';
import { mockDb } from '@blood-bowl-tracker/db/test-helpers';
import { Global, Injectable, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';

import { GameEventDispatchModule } from './game-event-dispatch.module';
import { GameEventDispatcherService } from './game-event-dispatcher.service';
import { GameEventGiveUpService } from './game-event-give-up.service';
import { GameEventPrunerService } from './game-event-pruner.service';
import { GameEventReplayService } from './game-event-replay.service';
import type {
  GameEventSubscriber,
  PoisonGameEvent,
  PoisonGameEventReporter,
} from './game-event-subscriber';
import {
  GAME_EVENT_SUBSCRIBERS,
  POISON_GAME_EVENT_REPORTER,
} from './game-event-subscriber';

@Injectable()
class FakeSubscriber implements GameEventSubscriber {
  readonly name = 'fake';
  readonly eventTypes = ['era_ended'] as const;
  handle(): Promise<void> {
    return Promise.resolve();
  }
}

@Injectable()
class FakeReporter implements PoisonGameEventReporter {
  report(_event: PoisonGameEvent): Promise<void> {
    return Promise.resolve();
  }
}

@Module({
  providers: [FakeSubscriber, FakeReporter],
  exports: [FakeSubscriber, FakeReporter],
})
class FakeHostModule {}

@Global()
@Module({
  providers: [
    { provide: DB, useValue: mockDb().db },
    LockNotAvailableClassifierService,
  ],
  exports: [DB, LockNotAvailableClassifierService],
})
class FakeDbModule {}

@Injectable()
class GiveUpTooling {
  constructor(
    readonly giveUps: GameEventGiveUpService,
    readonly replays: GameEventReplayService,
  ) {}
}

/** A feature module that does not import the dispatch module itself. */
@Module({ providers: [GiveUpTooling] })
class ToolingModule {}

describe('GameEventDispatchModule', () => {
  it('wires the dispatcher with the listed subscribers and the reporter', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        FakeDbModule,
        GameEventDispatchModule.register({
          imports: [FakeHostModule],
          subscribers: [FakeSubscriber],
          poisonReporter: FakeReporter,
        }),
      ],
    }).compile();

    expect(moduleRef.get(GameEventDispatcherService)).toBeInstanceOf(
      GameEventDispatcherService,
    );
    expect(moduleRef.get(GAME_EVENT_SUBSCRIBERS, { strict: false })).toEqual([
      expect.any(FakeSubscriber),
    ]);
    expect(moduleRef.get(POISON_GAME_EVENT_REPORTER)).toBeInstanceOf(
      FakeReporter,
    );
    expect(moduleRef.get(GameEventGiveUpService)).toBeInstanceOf(
      GameEventGiveUpService,
    );
    expect(moduleRef.get(GameEventPrunerService)).toBeInstanceOf(
      GameEventPrunerService,
    );
    expect(moduleRef.get(GameEventReplayService)).toBeInstanceOf(
      GameEventReplayService,
    );
  });

  it('is global, so a feature module can inject the give-up and replay services', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        FakeDbModule,
        GameEventDispatchModule.register({
          imports: [FakeHostModule],
          subscribers: [FakeSubscriber],
        }),
        ToolingModule,
      ],
    }).compile();

    const tooling = moduleRef.get(GiveUpTooling);
    expect(tooling.giveUps).toBeInstanceOf(GameEventGiveUpService);
    expect(tooling.replays).toBeInstanceOf(GameEventReplayService);
  });

  it('wires the dispatcher without a reporter when none is given', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        FakeDbModule,
        GameEventDispatchModule.register({
          imports: [FakeHostModule],
          subscribers: [FakeSubscriber],
        }),
      ],
    }).compile();

    expect(moduleRef.get(GameEventDispatcherService)).toBeInstanceOf(
      GameEventDispatcherService,
    );
    expect(() => {
      moduleRef.get(POISON_GAME_EVENT_REPORTER, { strict: false });
    }).toThrow();
  });
});
