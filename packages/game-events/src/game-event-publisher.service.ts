import type { Db, DbOrTx, NewGameEventRow } from '@blood-bowl-tracker/db';
import { DB, gameEvents } from '@blood-bowl-tracker/db';
import { Inject, Injectable } from '@nestjs/common';

import { GameEventOriginContextService } from './game-event-origin-context.service';
import type { GameEvent } from './game-event-schema';
import {
  CURRENT_GAME_EVENT_SCHEMA_VERSION,
  gameEventSchema,
} from './game-event-schema';
import { MissingGameEventOriginError } from './missing-game-event-origin-error';

/**
 * Publishes a game event into the outbox. Given the producer's transaction,
 * the event commits or rolls back with the data write it describes. The
 * payload type is checked at compile time and parsed again here, so a bad
 * event throws instead of being stored. The origin comes from
 * `GameEventOriginContextService`; publishing without one throws.
 */
@Injectable()
export class GameEventPublisherService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly originContext: GameEventOriginContextService,
  ) {}

  async publish(event: GameEvent, tx?: DbOrTx): Promise<void> {
    const origin = this.originContext.current();
    if (origin === undefined) {
      throw new MissingGameEventOriginError(event.type);
    }
    const parsed = gameEventSchema.parse(event);
    const row: NewGameEventRow = {
      type: parsed.type,
      origin,
      schemaVersion: CURRENT_GAME_EVENT_SCHEMA_VERSION,
      payload: parsed.payload,
    };
    await (tx ?? this.db).insert(gameEvents).values(row);
  }
}
