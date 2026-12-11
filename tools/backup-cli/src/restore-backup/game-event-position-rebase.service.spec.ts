import { PgClientService } from '@blood-bowl-tracker/cli-shared';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { mock, MockProxy } from 'vitest-mock-extended';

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

  it('pins the exact statement: both tables set to tx id 1, each only when it exists', () => {
    expect(REBASE_GAME_EVENT_POSITIONS_SQL).toBe(
      [
        'DO $$',
        'BEGIN',
        "  IF to_regclass('game_data.game_events') IS NOT NULL THEN",
        "    UPDATE game_data.game_events SET tx_id = '1';",
        '  END IF;',
        "  IF to_regclass('game_data.game_event_cursors') IS NOT NULL THEN",
        "    UPDATE game_data.game_event_cursors SET last_tx_id = '1';",
        '  END IF;',
        'END $$;',
      ].join('\n'),
    );
  });

  it('propagates a psql failure', async () => {
    pgClient.run.mockRejectedValue(new Error('psql exited with code 1'));

    await expect(service.rebase(DATABASE_URL)).rejects.toThrow(
      'psql exited with code 1',
    );
  });
});
