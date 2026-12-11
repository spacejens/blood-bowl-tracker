import {
  extractAllFilterValues,
  firstCallArg,
  mockDb,
  sqlText,
} from '@blood-bowl-tracker/db/test-helpers';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';

import { GameEventSubscriberLockService } from './game-event-subscriber-lock.service';

describe('GameEventSubscriberLockService', () => {
  async function build() {
    const moduleRef = await Test.createTestingModule({
      providers: [GameEventSubscriberLockService],
    }).compile();
    return moduleRef.get(GameEventSubscriberLockService);
  }

  it('asks Postgres for the transaction-scoped lock keyed by class id and name', async () => {
    const service = await build();
    const { db } = mockDb([{ locked: true }]);
    await service.tryLock(db, 'bounty-notifier');
    const query = firstCallArg(db.execute);
    expect(sqlText(query)).toContain('pg_try_advisory_xact_lock');
    expect(extractAllFilterValues(query)).toContain(4243);
    expect(JSON.stringify(query)).toContain('"bounty-notifier"');
  });

  it.each([
    [[{ locked: true }], true],
    [[{ locked: false }], false],
    [[], false],
  ])('maps %j to %s', async (rows, expected) => {
    const service = await build();
    const { db } = mockDb(rows);
    expect(await service.tryLock(db, 'x')).toBe(expected);
  });
});
