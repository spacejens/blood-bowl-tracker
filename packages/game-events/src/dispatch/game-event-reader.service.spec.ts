import { gameEvents } from '@blood-bowl-tracker/db';
import {
  extractAllFilterValues,
  firstCallArg,
  mockDb,
  sqlText,
} from '@blood-bowl-tracker/db/test-helpers';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';

import { GameEventReaderService } from './game-event-reader.service';

describe('GameEventReaderService', () => {
  async function build() {
    const moduleRef = await Test.createTestingModule({
      providers: [GameEventReaderService],
    }).compile();
    return moduleRef.get(GameEventReaderService);
  }

  it('reads the lowest wanted event above the cursor', async () => {
    const service = await build();
    const row = { id: 7, type: 'era_ended' };
    const { db, chains } = mockDb([row]);
    const result = await service.next(db, {
      after: 5,
      eventTypes: ['era_ended', 'player_killed'],
    });
    expect(result).toBe(row);
    expect(chains[0].from).toHaveBeenCalledWith(gameEvents);
    expect(extractAllFilterValues(firstCallArg(chains[0].where))).toEqual([
      5,
      'era_ended',
      'player_killed',
    ]);
    expect(sqlText(firstCallArg(chains[0].orderBy))).toContain('asc');
    expect(chains[0].limit).toHaveBeenCalledWith(1);
  });

  it('returns undefined when nothing is waiting', async () => {
    const service = await build();
    const { db } = mockDb([]);
    expect(
      await service.next(db, { after: 5, eventTypes: ['era_ended'] }),
    ).toBeUndefined();
  });
});
