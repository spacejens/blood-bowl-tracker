import { contract } from '@blood-bowl-tracker/api-contract';
import {
  AdvancementCostsService,
  ExternalSystemsService,
  ManualImportBatchesService,
  MissingTrophyAwardsService,
  SppAwardValuesService,
  TrophyAwardsService,
} from '@blood-bowl-tracker/game-data';
import { Injectable } from '@nestjs/common';
import { implement } from '@orpc/server';

import type { ImplementedContractRouter } from './contract-router.types';
import { UpsertHandlerService } from './upsert-handler.service';

/**
 * Routes for the curated entities whose procedures never use
 * RpcRouterFactoryService's generic route builders: each is keyed by
 * something other than external ids, or returns a shape of its own. Each
 * method returns one router block, which RpcRouterFactoryService.build()
 * places under its contract key. The comment on each method records why its
 * procedures are hand-written.
 */
@Injectable()
export class CuratedEntityRoutesService {
  constructor(
    private readonly upsertHandler: UpsertHandlerService,
    private readonly sppAwardValuesService: SppAwardValuesService,
    private readonly advancementCostsService: AdvancementCostsService,
    private readonly trophyAwardsService: TrophyAwardsService,
    private readonly missingTrophyAwards: MissingTrophyAwardsService,
    private readonly externalSystemsService: ExternalSystemsService,
    private readonly manualImportBatchesService: ManualImportBatchesService,
  ) {}

  // sppAwardValues: not routed through the upsert handler's `run`/
  // `runWithoutConflict`. Award values are keyed by (rulesSetId, raceId,
  // actionType) rather than external ids, so there is no CONFLICT error to map
  // and no entity+created shape to return. It does go through `runSync`, which
  // maps the service's authored-data rejections — a key named twice in one
  // batch, and a rules set or race that does not exist — to BAD_REQUEST.
  sppAwardValues(): ImplementedContractRouter<typeof contract.sppAwardValues> {
    return {
      sync: implement(contract.sppAwardValues.sync).handler(
        ({ input, errors }) =>
          this.upsertHandler.runSync(errors, () =>
            this.sppAwardValuesService.sync(input),
          ),
      ),
    };
  }

  // advancementCosts: hand-written for the same reason as sppAwardValues —
  // costs are keyed by (rulesSetId, leagueId, advancementNumber,
  // advancementKind) rather than external ids, so there is no CONFLICT error
  // to map and no entity+created shape to return. `runSync` maps the service's
  // authored-data rejections — a key named twice in one batch, a rules set,
  // league or skill that does not exist, and a kind/skill mismatch — to
  // BAD_REQUEST.
  advancementCosts(): ImplementedContractRouter<
    typeof contract.advancementCosts
  > {
    return {
      sync: implement(contract.advancementCosts.sync).handler(
        ({ input, errors }) =>
          this.upsertHandler.runSync(errors, () =>
            this.advancementCostsService.sync(input),
          ),
      ),
    };
  }

  // trophyAwards: `upsert` plus `computeMissing`, matching the contract —
  // award rows are few enough that batching buys nothing. No conflict class on
  // `upsert`: `trophy_awards` has a database unique constraint on its natural
  // key, so the dedup lookup can never match more than one row.
  // `runWithoutConflict` still maps a recipient-kind mismatch to BAD_REQUEST.
  trophyAwards(): ImplementedContractRouter<typeof contract.trophyAwards> {
    return {
      upsert: implement(contract.trophyAwards.upsert).handler(
        ({ input, errors }) =>
          this.upsertHandler.runWithoutConflict(errors, async () => {
            const { trophyAward, created } =
              await this.trophyAwardsService.upsert(input);
            return { entity: trophyAward, created };
          }),
      ),
      // Competition-scoped compute-in-place, like `matches.resolveOutcomes`:
      // the whole rule lives in MissingTrophyAwardsService, so the route is one
      // delegation and nothing else.
      computeMissing: implement(contract.trophyAwards.computeMissing).handler(
        ({ input }) =>
          this.missingTrophyAwards.computeMissingAwards(input.competitionId),
      ),
    };
  }

  // externalSystems: the only single-item upsert with no contract errors —
  // an external system is looked up and matched by its name alone (see
  // ExternalSystemsService.upsert), so there is no ambiguity between multiple
  // existing rows for it to catch. Hand-written rather than run through the
  // upsert handler so the absence is deliberate and visible.
  externalSystems(): ImplementedContractRouter<
    typeof contract.externalSystems
  > {
    return {
      upsert: implement(contract.externalSystems.upsert).handler(
        async ({ input }) => {
          const { system, created } =
            await this.externalSystemsService.upsert(input);
          return { ...system, created };
        },
      ),
      // No conflict-error class, for the same reason its single-item sibling
      // declares no CONFLICT error: an external system is matched by name
      // alone, so there is no ambiguity between existing rows. Passing
      // `undefined` keeps that omission explicit while still reusing the
      // shared per-item failure handling.
      upsertBatch: implement(contract.externalSystems.upsertBatch).handler(
        ({ input }) =>
          this.upsertHandler.runBatch(
            undefined,
            input.map((item) => async () => {
              const { system, created } =
                await this.externalSystemsService.upsert(item);
              return { entity: system, created };
            }),
          ),
      ),
    };
  }

  // manualImportBatches: tools/import-manual's ledger of applied batches. Not
  // an entity, so `list` reads straight through. `record` goes through the
  // upsert handler's `runManualImportBatchRecord`, which maps its one domain
  // failure -- a batch already recorded with a different content hash -- to
  // CONFLICT; the route only flattens the created flag into the batch.
  manualImportBatches(): ImplementedContractRouter<
    typeof contract.manualImportBatches
  > {
    return {
      list: implement(contract.manualImportBatches.list).handler(() =>
        this.manualImportBatchesService.listAll(),
      ),
      record: implement(contract.manualImportBatches.record).handler(
        async ({ input, errors }) => {
          const { batch, created } =
            await this.upsertHandler.runManualImportBatchRecord(errors, () =>
              this.manualImportBatchesService.record(input),
            );
          return { ...batch, created };
        },
      ),
    };
  }
}
