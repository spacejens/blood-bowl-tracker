import { DB, playerAdvancements } from '@blood-bowl-tracker/db';
import type { MockDbResult } from '@blood-bowl-tracker/db/test-helpers';
import {
  extractAllFilterValues,
  firstCallArg,
  mockDb,
} from '@blood-bowl-tracker/db/test-helpers';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';

import { CharacteristicAdvancementsQueriesService } from './characteristic-advancements-queries.service';

async function makeService(
  db: MockDbResult,
): Promise<CharacteristicAdvancementsQueriesService> {
  const moduleRef = await Test.createTestingModule({
    providers: [
      CharacteristicAdvancementsQueriesService,
      { provide: DB, useValue: db.db },
    ],
  }).compile();
  return moduleRef.get(CharacteristicAdvancementsQueriesService);
}

describe('CharacteristicAdvancementsQueriesService', () => {
  it("lists the player's active increases", async () => {
    const db = mockDb([
      { characteristic: 'AG', advancementOrder: 2, orderConfirmed: true },
    ]);
    const service = await makeService(db);

    expect(await service.listCharacteristicAdvancements(1)).toEqual([
      { characteristic: 'AG', advancementOrder: 2, orderConfirmed: true },
    ]);
    expect(db.chains[0].from).toHaveBeenCalledWith(playerAdvancements);
    expect(extractAllFilterValues(firstCallArg(db.chains[0].where))).toEqual([
      1,
      'characteristic',
      false,
    ]);
  });

  it('drops a row with no characteristic', async () => {
    const db = mockDb([
      { characteristic: null, advancementOrder: null, orderConfirmed: false },
    ]);
    const service = await makeService(db);

    expect(await service.listCharacteristicAdvancements(1)).toEqual([]);
  });
});
