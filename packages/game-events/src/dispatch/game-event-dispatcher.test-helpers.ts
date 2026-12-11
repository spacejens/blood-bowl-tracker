import type { GameEventRow } from '@blood-bowl-tracker/db';
import { DB } from '@blood-bowl-tracker/db';
import { mockDb } from '@blood-bowl-tracker/db/test-helpers';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Test } from '@nestjs/testing';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import type { GameEventParseResult } from '../game-event-parser.service';
import { GameEventParserService } from '../game-event-parser.service';
import type { StoredGameEvent } from '../game-event-schema';
import { GameEventCursorService } from './game-event-cursor.service';
import { GameEventDispatcherService } from './game-event-dispatcher.service';
import { GameEventReaderService } from './game-event-reader.service';
import { GameEventRetryStateService } from './game-event-retry-state.service';
import type { GameEventSubscriber } from './game-event-subscriber';
import { GAME_EVENT_SUBSCRIBERS } from './game-event-subscriber';
import { GameEventSubscriberLockService } from './game-event-subscriber-lock.service';
import { PoisonGameEventService } from './poison-game-event.service';

export function makeRow(id: number): GameEventRow {
  return { id, type: 'era_ended' } as unknown as GameEventRow;
}

export function makeEvent(id: number): StoredGameEvent {
  return { id, type: 'era_ended' } as unknown as StoredGameEvent;
}

export function makeSubscriber(
  name: string,
  eventTypes: GameEventSubscriber['eventTypes'] = ['era_ended'],
): MockProxy<GameEventSubscriber> {
  const subscriber = mock<GameEventSubscriber>();
  Object.assign(subscriber, { name, eventTypes });
  return subscriber;
}

export function okParse(id: number): GameEventParseResult {
  return { ok: true, event: makeEvent(id) };
}

export interface DispatcherHarness {
  service: GameEventDispatcherService;
  tx: ReturnType<typeof mockDb>['db'];
  transaction: ReturnType<typeof mockDb>['transaction'];
  locks: MockProxy<GameEventSubscriberLockService>;
  cursors: MockProxy<GameEventCursorService>;
  reader: MockProxy<GameEventReaderService>;
  parser: MockProxy<GameEventParserService>;
  poison: MockProxy<PoisonGameEventService>;
  retries: MockProxy<GameEventRetryStateService>;
  errorLog: MockProxy<ErrorLogService>;
}

/** Builds the dispatcher with every collaborator mocked and lenient defaults. */
export async function makeDispatcher(
  subscribers: GameEventSubscriber[],
): Promise<DispatcherHarness> {
  const { db, transaction } = mockDb();
  const locks = mock<GameEventSubscriberLockService>();
  const cursors = mock<GameEventCursorService>();
  const reader = mock<GameEventReaderService>();
  const parser = mock<GameEventParserService>();
  const poison = mock<PoisonGameEventService>();
  const retries = mock<GameEventRetryStateService>();
  const errorLog = mock<ErrorLogService>();
  locks.tryLock.mockResolvedValue(true);
  cursors.read.mockResolvedValue(0);
  retries.shouldWait.mockReturnValue(false);
  const moduleRef = await Test.createTestingModule({
    providers: [
      GameEventDispatcherService,
      { provide: DB, useValue: db },
      { provide: GAME_EVENT_SUBSCRIBERS, useValue: subscribers },
      { provide: GameEventSubscriberLockService, useValue: locks },
      { provide: GameEventCursorService, useValue: cursors },
      { provide: GameEventReaderService, useValue: reader },
      { provide: GameEventParserService, useValue: parser },
      { provide: PoisonGameEventService, useValue: poison },
      { provide: GameEventRetryStateService, useValue: retries },
      { provide: ErrorLogService, useValue: errorLog },
    ],
  }).compile();
  return {
    service: moduleRef.get(GameEventDispatcherService),
    tx: db,
    transaction,
    locks,
    cursors,
    reader,
    parser,
    poison,
    retries,
    errorLog,
  };
}
