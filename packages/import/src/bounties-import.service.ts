import type { ApiClient } from '@blood-bowl-tracker/api-client';
import { API_CLIENT } from '@blood-bowl-tracker/api-client';
import type { UpsertBounty } from '@blood-bowl-tracker/api-contract';
import { Inject, Injectable } from '@nestjs/common';

import type { BatchBuffer } from './batch-buffer.service';
import { BatchBufferService } from './batch-buffer.service';
import type { ImportError } from './types';

/**
 * Sends bounty upserts in batches. An importer writes every bounty of a run
 * the same way, so only the batched entry point exists: callers open a
 * batch with {@link createBatch}, feed it with {@link addToBatch}, and call
 * {@link flushBatch} once at the end of the phase for the trailing chunk.
 */
@Injectable()
export class BountiesImportService {
  constructor(
    @Inject(API_CLIENT) private readonly client: ApiClient,
    private readonly batchBuffer: BatchBufferService,
  ) {}

  createBatch(errors: ImportError[]): BatchBuffer<UpsertBounty> {
    return this.batchBuffer.create({
      upsertBatch: (items) => this.client.bounties.upsertBatch(items),
      errors,
      buildErrorMessage: (item, message) =>
        `Failed to import bounty "${String(item.externalIds[0]?.externalId)}": ${message}`,
    });
  }

  /** Buffers one bounty; returns how many items an auto-flush imported (0 if none). */
  addToBatch(
    batch: BatchBuffer<UpsertBounty>,
    data: UpsertBounty,
  ): Promise<number> {
    return this.batchBuffer.add(batch, data);
  }

  /** Sends the trailing partial chunk; returns how many items it imported. */
  flushBatch(batch: BatchBuffer<UpsertBounty>): Promise<number> {
    return this.batchBuffer.flush(batch);
  }
}
