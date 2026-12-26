import { gameEvents } from '@blood-bowl-tracker/db';
import {
  extractAllFilterValues,
  firstCallArg,
  mockDb,
  sqlText,
} from '@blood-bowl-tracker/db/test-helpers';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { GameEventReaderService } from './game-event-reader.service';

const HORIZON = 'pg_snapshot_xmin(pg_current_snapshot())';

/**
 * Whether `value` is bound anywhere in a captured condition. Drizzle keeps a
 * string interpolated into `sql` as a bare chunk (bound at query time),
 * which `extractAllFilterValues` deliberately ignores.
 */
function bindsString(node: unknown, value: string): boolean {
  if (node === value) {
    return true;
  }
  const chunks = (node as { queryChunks?: unknown[] } | null)?.queryChunks;
  return (chunks ?? []).some((chunk) => bindsString(chunk, value));
}

describe('GameEventReaderService', () => {
  let service: GameEventReaderService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [GameEventReaderService],
    }).compile();
    service = moduleRef.get(GameEventReaderService);
  });

  describe('next', () => {
    it('reads the first wanted event after the position, below the horizon, in (tx_id, id) order', async () => {
      const row = { id: 7, txId: '900', type: 'era_ended' };
      const { db, chains } = mockDb([row]);
      const result = await service.next(db, {
        after: { txId: '880', eventId: 5 },
        eventTypes: ['era_ended', 'player_killed'],
      });
      expect(result).toBe(row);
      const chain = defined(chains[0]);
      expect(chain.from).toHaveBeenCalledWith(gameEvents);
      const where = firstCallArg(chain.where);
      expect(sqlText(where)).toContain('::xid8');
      expect(sqlText(where)).toContain(HORIZON);
      expect(bindsString(where, '880')).toBe(true);
      expect(extractAllFilterValues(where)).toEqual([
        5,
        'era_ended',
        'player_killed',
      ]);
      const orderBy = defined(
        defined(chain.orderBy).mock.calls[0],
      ) as unknown[];
      expect(orderBy).toHaveLength(2);
      expect(orderBy.map((expr) => sqlText(expr))).toEqual([
        expect.stringContaining('asc'),
        expect.stringContaining('asc'),
      ]);
      expect(chain.limit).toHaveBeenCalledWith(1);
    });

    it('returns undefined when nothing is waiting', async () => {
      const { db } = mockDb([]);
      expect(
        await service.next(db, {
          after: { txId: '0', eventId: 0 },
          eventTypes: ['era_ended'],
        }),
      ).toBeUndefined();
    });
  });

  describe('end', () => {
    it('is the last position below the horizon', async () => {
      const { db, chains } = mockDb([{ txId: '901', eventId: 12 }]);
      expect(await service.end(db)).toEqual({ txId: '901', eventId: 12 });
      const chain = defined(chains[0]);
      expect(chain.from).toHaveBeenCalledWith(gameEvents);
      expect(sqlText(firstCallArg(chain.where))).toContain(HORIZON);
      const orderBy = defined(
        defined(chain.orderBy).mock.calls[0],
      ) as unknown[];
      expect(orderBy.map((expr) => sqlText(expr))).toEqual([
        expect.stringContaining('desc'),
        expect.stringContaining('desc'),
      ]);
      expect(chain.limit).toHaveBeenCalledWith(1);
    });

    it('is the start when no finished event exists', async () => {
      const { db } = mockDb([]);
      expect(await service.end(db)).toEqual({ txId: '0', eventId: 0 });
    });
  });
});
