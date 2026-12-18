import type { ApiClient } from '@blood-bowl-tracker/api-client';
import { API_CLIENT } from '@blood-bowl-tracker/api-client';
import type {
  ExternalId,
  PlayerLookupResult,
} from '@blood-bowl-tracker/api-contract';
import {
  ImportResultService,
  UpsertRecorderService,
} from '@blood-bowl-tracker/import-shared';
import { Inject, Injectable } from '@nestjs/common';

import { DEFAULT_BATCH_CHUNK_SIZE } from './batch-buffer.service';
import type { ImportError } from './types';

/** A player found by `players.lookupBatch`. */
export interface PlayerLookup {
  id: number;
  teamEraId: number;
  eraId: number;
}

/**
 * Looks players up by external id over `players.lookupBatch`, which answers
 * each found player's id, current team era and that team era's era. An import
 * tool uses it to link records to players already in the database that it did
 * not upsert itself in the current run.
 *
 * Like `ReferenceLookupService.lookupMap`, a failed call ends up in the
 * caller's `errors`; here it is recorded directly, because a miss here turns
 * into warnings and skipped records further down the run. A failed chunk is
 * still answered as not found, so the caller's own not-found handling applies
 * to it. An unreachable API is rethrown instead, so the run stops.
 */
@Injectable()
export class PlayerLookupService {
  constructor(
    @Inject(API_CLIENT) private readonly client: ApiClient,
    private readonly importResults: ImportResultService,
    private readonly recorder: UpsertRecorderService,
  ) {}

  /**
   * Answers index-aligned with `refs`: the player, or `undefined` when it is
   * not found or its chunk's call failed. Sent in chunks of
   * `DEFAULT_BATCH_CHUNK_SIZE`, so one payload stays bounded and one
   * transport hiccup costs one chunk, not the whole lookup.
   */
  async lookupMany(
    refs: readonly ExternalId[],
    errors: ImportError[],
  ): Promise<(PlayerLookup | undefined)[]> {
    const answers: (PlayerLookup | undefined)[] = [];
    for (let i = 0; i < refs.length; i += DEFAULT_BATCH_CHUNK_SIZE) {
      const chunk = refs.slice(i, i + DEFAULT_BATCH_CHUNK_SIZE);
      answers.push(...(await this.lookupChunk(chunk, errors)));
    }
    return answers;
  }

  private async lookupChunk(
    chunk: readonly ExternalId[],
    errors: ImportError[],
  ): Promise<(PlayerLookup | undefined)[]> {
    let results: PlayerLookupResult[];
    try {
      results = await this.client.players.lookupBatch([...chunk]);
    } catch (error) {
      this.recorder.rethrowIfApiUnreachable(error);
      const importError = this.importResults.error({
        item: { kind: 'player', refCount: chunk.length },
        message:
          `Player lookup failed for a batch of ${chunk.length} ` +
          `reference(s): ${this.recorder.messageOf(error)}. Every player in ` +
          'this batch is treated as not found.',
      });
      errors.push(
        this.recorder.isTransportFailure(error)
          ? { ...importError, kind: 'transport' }
          : importError,
      );
      return chunk.map(() => undefined);
    }
    // A short reply would otherwise read as "not found" for the missing
    // tail, hiding a server fault behind a plausible answer.
    if (results.length !== chunk.length) {
      errors.push(
        this.importResults.error({
          item: { kind: 'player', refCount: chunk.length },
          message:
            `Player lookup answered ${results.length} result(s) for a ` +
            `batch of ${chunk.length} reference(s). Players without an ` +
            'answer are treated as not found.',
        }),
      );
    }
    return chunk.map((_ref, index) => {
      const result = results[index] as PlayerLookupResult | undefined;
      return result?.found === true
        ? { id: result.id, teamEraId: result.teamEraId, eraId: result.eraId }
        : undefined;
    });
  }
}
