import { PgClientService } from '@blood-bowl-tracker/production-access';
import { Injectable } from '@nestjs/common';

import {
  PSQL_FLAGS,
  PSQL_TIMEOUT_MS,
} from '../verify-backup/restored-database-query.service';

/**
 * Sets every game event's `tx_id` to `1` and moves every cursor to the end of
 * the restored events: `last_tx_id` `1` and `last_event_id` the greatest event
 * id (`0` when there are none).
 * Those are `xid8` transaction ids, which only mean something inside the
 * cluster that issued them, but a dump copies them verbatim; a fresh cluster
 * counts from a low number, so restored cursors would sit far above every
 * new event and silently skip them, while restored events would never fall
 * below the horizon. Delivery order is `(tx_id, id)`, which can differ from
 * `id` order, so a shared `tx_id` cannot keep a cursor's position relative to
 * the events: it could skip an undelivered event or redeliver a delivered one.
 * Marking every restored event as delivered for every subscriber is
 * unambiguous, and a local copy of production should not replay old
 * notifications anyway; later local events (`tx_id` of 3 or more) are
 * delivered. Neither table is history-tracked, so a plain update is enough.
 * A table the backup predates is skipped (plpgsql plans a branch only when it
 * runs); cursors then go to `(1, 0)` when only the events table is missing.
 */
export const REBASE_GAME_EVENT_POSITIONS_SQL = [
  'DO $$',
  'BEGIN',
  "  IF to_regclass('game_events.game_events') IS NOT NULL THEN",
  "    UPDATE game_events.game_events SET tx_id = '1';",
  '  END IF;',
  "  IF to_regclass('game_events.game_event_cursors') IS NOT NULL THEN",
  "    IF to_regclass('game_events.game_events') IS NOT NULL THEN",
  '      UPDATE game_events.game_event_cursors',
  "        SET last_tx_id = '1',",
  '            last_event_id = COALESCE(',
  '              (SELECT max(id) FROM game_events.game_events), 0);',
  '    ELSE',
  "      UPDATE game_events.game_event_cursors SET last_tx_id = '1', last_event_id = 0;",
  '    END IF;',
  '  END IF;',
  'END $$;',
].join('\n');

/** Makes the game event positions of a restored dump valid in its new cluster. */
@Injectable()
export class GameEventPositionRebaseService {
  constructor(private readonly pgClient: PgClientService) {}

  async rebase(databaseUrl: string): Promise<void> {
    await this.pgClient.run({
      program: 'psql',
      args: [...PSQL_FLAGS, `--command=${REBASE_GAME_EVENT_POSITIONS_SQL}`],
      databaseUrl,
      timeoutMs: PSQL_TIMEOUT_MS,
    });
  }
}
