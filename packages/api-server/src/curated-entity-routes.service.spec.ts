import {
  AdvancementCostsService,
  AdvancementCostValidationError,
  ExternalSystemsService,
  ManualImportBatchContentMismatchError,
  ManualImportBatchesService,
  MissingRequiredFieldError,
  MissingTrophyAwardsService,
  SppAwardValuesService,
  SppAwardValueValidationError,
  TrophyAwardRecipientMismatchError,
  TrophyAwardsService,
} from '@blood-bowl-tracker/game-data';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { call } from '@orpc/server';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { CuratedEntityRoutesService } from './curated-entity-routes.service';
import { UpsertHandlerService } from './upsert-handler.service';

const system = {
  id: 1,
  name: 'BBL',
  category: 'imported_data_source' as const,
  createdAt: new Date('2026-01-01'),
  updatedAt: new Date('2026-01-01'),
  historyVersion: 1,
  historyPeriod: '["2026-01-01 00:00:00+00",)',
};

describe('CuratedEntityRoutesService', () => {
  let service: CuratedEntityRoutesService;
  let sppAwardValues: MockProxy<SppAwardValuesService>;
  let advancementCosts: MockProxy<AdvancementCostsService>;
  let trophyAwards: MockProxy<TrophyAwardsService>;
  let missingTrophyAwards: MockProxy<MissingTrophyAwardsService>;
  let externalSystems: MockProxy<ExternalSystemsService>;
  let manualImportBatches: MockProxy<ManualImportBatchesService>;

  beforeEach(async () => {
    sppAwardValues = mock<SppAwardValuesService>();
    advancementCosts = mock<AdvancementCostsService>();
    trophyAwards = mock<TrophyAwardsService>();
    missingTrophyAwards = mock<MissingTrophyAwardsService>();
    externalSystems = mock<ExternalSystemsService>();
    manualImportBatches = mock<ManualImportBatchesService>();
    const moduleRef = await Test.createTestingModule({
      providers: [
        CuratedEntityRoutesService,
        // Pure, dependency-free exception classification (CLAUDE.md carve-out).
        UpsertHandlerService,
        { provide: SppAwardValuesService, useValue: sppAwardValues },
        { provide: AdvancementCostsService, useValue: advancementCosts },
        { provide: TrophyAwardsService, useValue: trophyAwards },
        { provide: MissingTrophyAwardsService, useValue: missingTrophyAwards },
        { provide: ExternalSystemsService, useValue: externalSystems },
        { provide: ManualImportBatchesService, useValue: manualImportBatches },
      ],
    }).compile();
    service = moduleRef.get(CuratedEntityRoutesService);
  });

  describe('sppAwardValues', () => {
    const input = {
      values: [
        {
          rulesSetId: 1,
          raceId: null,
          actionType: 'touchdown' as const,
          sppValue: 3,
        },
      ],
    };

    it('syncs SPP award values through the service', async () => {
      sppAwardValues.sync.mockResolvedValue({ sppAwardValueIds: [11] });

      await expect(call(service.sppAwardValues().sync, input)).resolves.toEqual(
        { sppAwardValueIds: [11] },
      );
      expect(sppAwardValues.sync).toHaveBeenCalledWith(input);
    });

    it('reports a rejected batch as BAD_REQUEST with the service message', async () => {
      sppAwardValues.sync.mockRejectedValue(
        new SppAwardValueValidationError(
          'Rules set 1 does not exist, so no SPP award value can be recorded under it',
        ),
      );

      await expect(
        call(service.sppAwardValues().sync, input),
      ).rejects.toMatchObject({
        code: 'BAD_REQUEST',
        message:
          'Rules set 1 does not exist, so no SPP award value can be recorded under it',
      });
    });

    it('lets an unrelated failure through untouched', async () => {
      sppAwardValues.sync.mockRejectedValue(new Error('connection lost'));

      await expect(call(service.sppAwardValues().sync, input)).rejects.toThrow(
        'connection lost',
      );
    });
  });

  describe('advancementCosts', () => {
    const input = {
      costs: [
        {
          rulesSetId: 1,
          advancementNumber: 1,
          advancementKind: 'table_roll' as const,
          sppCost: 6,
        },
      ],
    };

    it('syncs advancement costs through the service', async () => {
      advancementCosts.sync.mockResolvedValue({ advancementCostIds: [11] });

      await expect(
        call(service.advancementCosts().sync, input),
      ).resolves.toEqual({ advancementCostIds: [11] });
      expect(advancementCosts.sync).toHaveBeenCalledWith(input);
    });

    it('reports a rejected batch as BAD_REQUEST with the service message', async () => {
      advancementCosts.sync.mockRejectedValue(
        new AdvancementCostValidationError(
          'Rules set 1 does not exist, so no advancement cost can be recorded under it',
        ),
      );

      await expect(
        call(service.advancementCosts().sync, input),
      ).rejects.toMatchObject({
        code: 'BAD_REQUEST',
        message:
          'Rules set 1 does not exist, so no advancement cost can be recorded under it',
      });
    });

    it('lets an unrelated failure through untouched', async () => {
      advancementCosts.sync.mockRejectedValue(new Error('connection lost'));

      await expect(
        call(service.advancementCosts().sync, input),
      ).rejects.toThrow('connection lost');
    });

    it('rejects a non-positive SPP cost at the contract boundary', async () => {
      await expect(
        call(service.advancementCosts().sync, {
          costs: [{ ...defined(input.costs[0]), sppCost: 0 }],
        }),
      ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
      expect(advancementCosts.sync).not.toHaveBeenCalled();
    });
  });

  it('flattens an upserted trophy award and its created flag', async () => {
    const trophyAward = {
      id: 7,
      trophyId: 1,
      competitionId: 2,
      teamEraId: 3,
      playerId: 4,
      grantedSkillId: null,
      createdAt: new Date('2026-01-01'),
      updatedAt: new Date('2026-01-01'),
      historyVersion: 1,
      historyPeriod: '["2026-01-01 00:00:00+00",)',
    };
    trophyAwards.upsert.mockResolvedValue({ trophyAward, created: true });
    const input = { trophyId: 1, competitionId: 2, teamEraId: 3, playerId: 4 };

    await expect(call(service.trophyAwards().upsert, input)).resolves.toEqual({
      id: 7,
      trophyId: 1,
      competitionId: 2,
      teamEraId: 3,
      playerId: 4,
      grantedSkillId: null,
      createdAt: trophyAward.createdAt,
      created: true,
    });
    expect(trophyAwards.upsert).toHaveBeenCalledWith(input);
  });

  it('translates a recipient-kind mismatch into BAD_REQUEST', async () => {
    trophyAwards.upsert.mockRejectedValue(
      new TrophyAwardRecipientMismatchError('wrong recipient'),
    );

    await expect(
      call(service.trophyAwards().upsert, {
        trophyId: 1,
        competitionId: 2,
        teamEraId: 3,
        playerId: 4,
      }),
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: 'wrong recipient',
    });
  });

  it("computes a competition's missing trophy awards", async () => {
    const outcome = {
      competitionId: 3,
      createdAwardCount: 2,
      awardedTrophyIds: [10, 11],
    };
    missingTrophyAwards.computeMissingAwards.mockResolvedValue(outcome);

    await expect(
      call(service.trophyAwards().computeMissing, { competitionId: 3 }),
    ).resolves.toEqual(outcome);
    expect(missingTrophyAwards.computeMissingAwards).toHaveBeenCalledWith(3);
  });

  it('flattens an upserted external system and its created flag', async () => {
    externalSystems.upsert.mockResolvedValue({ system, created: false });

    await expect(
      call(service.externalSystems().upsert, {
        name: 'BBL',
        category: 'imported_data_source',
      }),
    ).resolves.toEqual({
      id: 1,
      name: 'BBL',
      category: 'imported_data_source',
      createdAt: new Date('2026-01-01'),
      created: false,
    });
  });

  it('upserts a batch of external systems item by item', async () => {
    externalSystems.upsert.mockResolvedValue({ system, created: false });

    await expect(
      call(service.externalSystems().upsertBatch, [
        { name: 'BBL', category: 'imported_data_source' as const },
      ]),
    ).resolves.toEqual([
      {
        id: 1,
        name: 'BBL',
        category: 'imported_data_source',
        createdAt: new Date('2026-01-01'),
        success: true,
        created: false,
      },
    ]);
  });

  it('reports a failed external system as its own batch entry without failing its siblings', async () => {
    externalSystems.upsert
      .mockRejectedValueOnce(
        new MissingRequiredFieldError('category is required'),
      )
      .mockResolvedValueOnce({ system, created: true });

    await expect(
      call(service.externalSystems().upsertBatch, [
        { name: 'TP', category: 'imported_data_source' as const },
        { name: 'BBL', category: 'imported_data_source' as const },
      ]),
    ).resolves.toEqual([
      { success: false, error: 'category is required' },
      {
        id: 1,
        name: 'BBL',
        category: 'imported_data_source',
        createdAt: new Date('2026-01-01'),
        success: true,
        created: true,
      },
    ]);
  });

  describe('manualImportBatches', () => {
    const batch = {
      name: '001-initial-seed',
      contentHash: 'a'.repeat(64),
      appliedAt: new Date('2026-10-18T00:00:00Z'),
    };
    const input = { name: batch.name, contentHash: batch.contentHash };

    it('lists the recorded batches', async () => {
      manualImportBatches.listAll.mockResolvedValue([batch]);

      await expect(
        call(service.manualImportBatches().list, {}),
      ).resolves.toEqual([batch]);
    });

    it('records a batch and flattens its created flag', async () => {
      manualImportBatches.record.mockResolvedValue({ batch, created: true });

      await expect(
        call(service.manualImportBatches().record, input),
      ).resolves.toEqual({ ...batch, created: true });
      expect(manualImportBatches.record).toHaveBeenCalledWith(input);
    });

    it('translates a content mismatch into CONFLICT', async () => {
      manualImportBatches.record.mockRejectedValue(
        new ManualImportBatchContentMismatchError('edited'),
      );

      await expect(
        call(service.manualImportBatches().record, input),
      ).rejects.toMatchObject({ code: 'CONFLICT', message: 'edited' });
    });

    it('lets any other failure propagate', async () => {
      manualImportBatches.record.mockRejectedValue(new Error('database down'));

      await expect(
        call(service.manualImportBatches().record, input),
      ).rejects.toThrow('database down');
    });
  });
});
