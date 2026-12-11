import { AsyncLocalStorage } from 'node:async_hooks';

import type { GameEventOrigin } from '@blood-bowl-tracker/domain-enums';
import { Injectable } from '@nestjs/common';

/**
 * One storage for the whole process, so every instance of the service (one
 * per Nest application or testing module) sees the same context.
 */
const storage = new AsyncLocalStorage<GameEventOrigin>();

/**
 * Carries the origin of the work in progress to the game event publisher,
 * through every await, without threading it through each call. Entry points
 * set it: `packages/api-server` from the caller's bearer token, the bot's
 * live TP import as `tp-live`, the bot's era-end clock as `clock`.
 */
@Injectable()
export class GameEventOriginContextService {
  run<T>(origin: GameEventOrigin, work: () => Promise<T>): Promise<T> {
    return storage.run(origin, work);
  }

  current(): GameEventOrigin | undefined {
    return storage.getStore();
  }
}
