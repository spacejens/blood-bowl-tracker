import type { GameEventRow } from '@blood-bowl-tracker/db';
import { Injectable } from '@nestjs/common';

import type { StoredGameEvent } from './game-event-schema';
import {
  CURRENT_GAME_EVENT_SCHEMA_VERSION,
  gameEventSchema,
} from './game-event-schema';

export type GameEventParseResult =
  { ok: true; event: StoredGameEvent } | { ok: false; reason: string };

/**
 * Reads a stored outbox row back into a typed event, through the same zod
 * union it was published with. A row that does not parse is a poison event;
 * the reason says why. A future schema version gets its upgrade step here,
 * before the parse.
 */
@Injectable()
export class GameEventParserService {
  parse(row: GameEventRow): GameEventParseResult {
    if (row.schemaVersion !== CURRENT_GAME_EVENT_SCHEMA_VERSION) {
      return {
        ok: false,
        reason: `Unknown schema version ${row.schemaVersion}`,
      };
    }
    const parsed = gameEventSchema.safeParse({
      type: row.type,
      payload: row.payload,
    });
    if (!parsed.success) {
      return { ok: false, reason: parsed.error.message };
    }
    return {
      ok: true,
      event: {
        ...parsed.data,
        id: row.id,
        origin: row.origin,
        occurredAt: row.occurredAt,
      },
    };
  }
}
