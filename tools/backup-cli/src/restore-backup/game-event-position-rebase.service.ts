import { PgClientService } from '@blood-bowl-tracker/cli-shared';
import { Injectable } from '@nestjs/common';

import {
  PSQL_FLAGS,
  PSQL_TIMEOUT_MS,
} from '../verify-backup/restored-database-query.service';

/**
 * Sets every game event's `tx_id` and every cursor's `last_tx_id` to `1`.
 * Those are `xid8` transaction ids, which only mean something inside the
 * cluster that issued them, but a dump copies them verbatim; a fresh cluster
 * counts from a low number, so restored cursors would sit far above every
 * new event and silently skip them, while restored events would never fall
 * below the horizon. One shared `tx_id` keeps the events' `id` order and
 * every cursor's position relative to them. Neither table is
 * history-tracked, so a plain update is enough. A table the backup predates
 * is skipped (plpgsql plans a branch only when it runs).
 */
export const REBASE_GAME_EVENT_POSITIONS_SQL = [
  'DO $$',
  'BEGIN',
  "  IF to_regclass('game_data.game_events') IS NOT NULL THEN",
  "    UPDATE game_data.game_events SET tx_id = '1';",
  '  END IF;',
  "  IF to_regclass('game_data.game_event_cursors') IS NOT NULL THEN",
  "    UPDATE game_data.game_event_cursors SET last_tx_id = '1';",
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
