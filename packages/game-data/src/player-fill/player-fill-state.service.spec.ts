import { DB } from '@blood-bowl-tracker/db';
import type { MockDbResult } from '@blood-bowl-tracker/db/test-helpers';
import {
  extractAllFilterValues,
  extractJoinColumns,
  firstCallArg,
  mockDb,
} from '@blood-bowl-tracker/db/test-helpers';
import {
  BIG_GUY_KEYWORD_NAME,
  TP_EXTERNAL_SYSTEM_NAME,
} from '@blood-bowl-tracker/domain-enums';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import type { StoredPlayerAdvancement } from '../player-skills/player-advancement-reads.service';
import { PlayerAdvancementReadsService } from '../player-skills/player-advancement-reads.service';
import { PlayerFillStateService } from './player-fill-state.service';

async function makeService(...rowsPerQuery: unknown[][]): Promise<{
  service: PlayerFillStateService;
  db: MockDbResult;
  reads: MockProxy<PlayerAdvancementReadsService>;
}> {
  const db = mockDb(...rowsPerQuery);
  const reads = mock<PlayerAdvancementReadsService>();
  reads.listStoredAdvancements.mockResolvedValue([]);
  const moduleRef = await Test.createTestingModule({
    providers: [
      PlayerFillStateService,
      { provide: DB, useValue: db.db },
      { provide: PlayerAdvancementReadsService, useValue: reads },
    ],
  }).compile();
  return { service: moduleRef.get(PlayerFillStateService), db, reads };
}

const playerRow = {
  move: 0,
  strength: 0,
  agility: 0,
  passing: null,
  armour: 0,
  sppTotal: null,
  sppAdjustment: null,
  unspentSpp: null,
  status: null,
  moveReductionCount: 0,
  strengthReductionCount: 0,
  agilityReductionCount: 0,
  passingReductionCount: 0,
  armourReductionCount: 1,
  isStarPlayer: false,
  isJourneyman: false,
  positionId: 30,
  eraId: 4,
};

const storedRow: StoredPlayerAdvancement = {
  skillId: 70,
  characteristic: null,
  attributeValue: null,
  source: 'starting',
  isFreeExtra: false,
  advancementOrder: null,
  orderConfirmed: false,
};

describe('PlayerFillStateService', () => {
  it('is undefined for a player that does not exist, after one read', async () => {
    const { service, db, reads } = await makeService([]);

    await expect(service.load(9)).resolves.toBeUndefined();
    expect(db.db.select).toHaveBeenCalledTimes(1);
    expect(reads.listStoredAdvancements).not.toHaveBeenCalled();
  });

  it('reads the player, his TP id, whether he is incomplete, his era rules sets and his rows', async () => {
    const { service, reads } = await makeService(
      [playerRow],
      [{ externalSystemId: 3, externalId: '586220' }],
      [{ id: 9 }],
      [{ rulesSetId: 2 }, { rulesSetId: 5 }],
    );
    reads.listStoredAdvancements.mockResolvedValue([storedRow]);

    await expect(service.load(9)).resolves.toEqual({
      playerId: 9,
      isStarPlayer: false,
      isJourneyman: false,
      isBigGuyPosition: false,
      tpExternalId: { externalSystemId: 3, externalId: '586220' },
      positionId: 30,
      eraId: 4,
      incomplete: true,
      fields: {
        move: 0,
        strength: 0,
        agility: 0,
        passing: null,
        armour: 0,
        sppTotal: null,
        sppAdjustment: null,
        unspentSpp: null,
        status: null,
      },
      reductions: {
        moveReductionCount: 0,
        strengthReductionCount: 0,
        agilityReductionCount: 0,
        passingReductionCount: 0,
        armourReductionCount: 1,
      },
      rows: [storedRow],
      rulesSetIds: [2, 5],
    });
    expect(reads.listStoredAdvancements).toHaveBeenCalledWith(9);
  });

  it('reads the stored journeyman marker', async () => {
    const { service } = await makeService(
      [{ ...playerRow, isJourneyman: true }],
      [],
      [],
      [],
      [],
    );

    expect((await service.load(9))?.isJourneyman).toBe(true);
  });

  it("finds the Big Guy keyword on his position under his era's rules sets", async () => {
    const { service, db } = await makeService(
      [playerRow],
      [],
      [],
      [{ rulesSetId: 2 }],
      [{ id: 1 }],
    );

    expect((await service.load(9))?.isBigGuyPosition).toBe(true);
    const where = firstCallArg(defined(db.chains[4]).where);
    expect(extractJoinColumns(where)).toEqual([
      'position_rules_sets.position_id',
      'era_rules_sets.era_id',
      'keywords.name',
    ]);
    expect(extractAllFilterValues(where)).toEqual([
      30,
      4,
      BIG_GUY_KEYWORD_NAME,
    ]);
  });

  it('is not a Big Guy position without that keyword', async () => {
    const { service } = await makeService([playerRow], [], [], [], []);

    expect((await service.load(9))?.isBigGuyPosition).toBe(false);
  });

  it('reports a complete player without a TP id as such', async () => {
    const { service } = await makeService([playerRow], [], [], []);

    const state = await service.load(9);

    expect(state?.incomplete).toBe(false);
    expect(state?.tpExternalId).toBeUndefined();
  });

  it('asks whether he is incomplete through the shared criteria', async () => {
    const { service, db } = await makeService([playerRow]);

    await service.load(9);

    expect(
      extractJoinColumns(firstCallArg(defined(db.chains[2]).where)),
    ).toEqual([
      'players.id',
      'players.move',
      'players.strength',
      'players.agility',
      'players.armour',
      'players.spp_total',
      'players.spp_adjustment',
      'players.status',
    ]);
  });

  it("takes his TP id only from the player's TP external ids", async () => {
    const { service, db } = await makeService([playerRow]);

    await service.load(9);

    const where = firstCallArg(defined(db.chains[1]).where);
    expect(extractJoinColumns(where)).toEqual([
      'players_external_ids.player_id',
      'external_systems.name',
    ]);
    expect(extractAllFilterValues(where)).toEqual([9, TP_EXTERNAL_SYSTEM_NAME]);
  });
});
