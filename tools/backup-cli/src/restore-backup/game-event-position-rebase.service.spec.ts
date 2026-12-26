import { PgClientService } from '@blood-bowl-tracker/production-access';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { PSQL_TIMEOUT_MS } from '../verify-backup/restored-database-query.service';
import {
  GameEventPositionRebaseService,
  REBASE_GAME_EVENT_POSITIONS_SQL,
} from './game-event-position-rebase.service';

const DATABASE_URL =
  'postgres://blood_bowl:blood_bowl@localhost:5433/blood_bowl';

describe('GameEventPositionRebaseService', () => {
  let service: GameEventPositionRebaseService;
  let pgClient: MockProxy<PgClientService>;

  beforeEach(async () => {
    pgClient = mock<PgClientService>();
    const moduleRef = await Test.createTestingModule({
      providers: [
        GameEventPositionRebaseService,
        { provide: PgClientService, useValue: pgClient },
      ],
    }).compile();
    service = moduleRef.get(GameEventPositionRebaseService);
  });

  it('runs the rebase as one psql statement that stops on error', async () => {
    pgClient.run.mockResolvedValue('');

    await service.rebase(DATABASE_URL);

    expect(pgClient.run).toHaveBeenCalledWith({
      program: 'psql',
      args: [
        '--no-psqlrc',
        '--tuples-only',
        '--no-align',
        '--set=ON_ERROR_STOP=1',
        `--command=${REBASE_GAME_EVENT_POSITIONS_SQL}`,
      ],
      databaseUrl: DATABASE_URL,
      timeoutMs: PSQL_TIMEOUT_MS,
    });
  });

  it('pins the exact statement: events at tx id 1, every cursor at the end of the events', () => {
    expect(REBASE_GAME_EVENT_POSITIONS_SQL).toBe(
      [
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
      ].join('\n'),
    );
  });

  it('puts cursors at event id 0 when there are no events or no events table', () => {
    expect(REBASE_GAME_EVENT_POSITIONS_SQL).toContain(
      'COALESCE(\n              (SELECT max(id) FROM game_events.game_events), 0)',
    );
    expect(REBASE_GAME_EVENT_POSITIONS_SQL).toContain(
      "SET last_tx_id = '1', last_event_id = 0;",
    );
  });

  it('propagates a psql failure', async () => {
    pgClient.run.mockRejectedValue(new Error('psql exited with code 1'));

    await expect(service.rebase(DATABASE_URL)).rejects.toThrow(
      'psql exited with code 1',
    );
  });
});
