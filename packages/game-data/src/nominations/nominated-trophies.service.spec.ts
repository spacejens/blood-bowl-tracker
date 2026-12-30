import { DB } from '@blood-bowl-tracker/db';
import type { QueryOutcome } from '@blood-bowl-tracker/db/test-helpers';
import {
  extractAllFilterValues,
  firstCallArg,
  mockDb,
} from '@blood-bowl-tracker/db/test-helpers';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';

import { NominatedTrophiesService } from './nominated-trophies.service';

async function makeService(...rows: QueryOutcome[]) {
  const mocked = mockDb(...rows);
  const moduleRef = await Test.createTestingModule({
    providers: [NominatedTrophiesService, { provide: DB, useValue: mocked.db }],
  }).compile();
  return { ...mocked, service: moduleRef.get(NominatedTrophiesService) };
}

describe('NominatedTrophiesService', () => {
  it('finds the accepting trophies of the group or its league', async () => {
    const { service, chains } = await makeService([{ id: 4 }, { id: 6 }]);

    await expect(
      service.acceptingIds({ competitionGroupId: 2, leagueId: 3 }),
    ).resolves.toEqual([4, 6]);
    expect(
      extractAllFilterValues(firstCallArg(defined(chains[0]).where)),
    ).toEqual([true, 2, 3]);
  });

  it.each([
    [[{ id: 9 }], true],
    [[], false],
  ])('with awards %j, says awarded: %s', async (rows, awarded) => {
    const { service } = await makeService(rows);

    await expect(service.isAwarded(1, [4])).resolves.toBe(awarded);
  });

  it('asks nothing with no trophies', async () => {
    const { service, chains } = await makeService();

    await expect(service.isAwarded(1, [])).resolves.toBe(false);
    expect(chains).toHaveLength(0);
  });

  it("reads with the caller's transaction when given one", async () => {
    const { service, chains } = await makeService();
    const tx = mockDb([{ id: 4 }], [{ id: 9 }]);

    await service.acceptingIds({ competitionGroupId: 2, leagueId: 3 }, tx.db);
    await service.isAwarded(1, [4], tx.db);

    expect(tx.chains).toHaveLength(2);
    expect(chains).toHaveLength(0);
  });
});
