import type { ExternalId } from '@blood-bowl-tracker/api-contract';
import {
  ImportResultService,
  UpsertRecorderService,
} from '@blood-bowl-tracker/import-shared';
import { Injectable } from '@nestjs/common';

import { ExternalIdResolverService } from './external-id-resolver.service';
import type { ResolvableEntityKind } from './resolvable-entity-kind';
import { ResolvedReferences } from './resolved-references';

/**
 * Resolve cross-references over the API. `tools/import-bbl` and
 * `tools/import-tp` both use `lookupMap`: collect every reference a step
 * needs, resolve them all in one batched round trip, then look each record's
 * reference up locally. Reporting a miss is the caller's job, because callers
 * phrase that error in their own source-specific terms. Callers report
 * misses through `ResolvedReferencesService`, which tags them transport when
 * the lookup itself failed in transport.
 *
 * `tools/import-manual` uses `ExternalIdResolverService` directly instead,
 * because its curated data files name external systems by *name*, and its
 * long-standing error messages quote that name rather than the numeric id
 * the API works in.
 */
@Injectable()
export class ReferenceLookupService {
  constructor(
    private readonly resolver: ExternalIdResolverService,
    private readonly importResults: ImportResultService,
    private readonly recorder: UpsertRecorderService,
  ) {}

  /** Stable map key for an external-id pair. See lookupMap. */
  keyOf(ref: ExternalId): string {
    return `${ref.externalSystemId}\t${ref.externalId}`;
  }

  /**
   * Resolve many refs in one round trip and answer a map keyed by `keyOf`,
   * containing only the ones that resolved.
   *
   * This is what the high-volume BBL and TP steps use: they collect every
   * reference a step needs, resolve them all at once, then look each record's
   * reference up locally. That keeps the network cost at one round trip per
   * step instead of one per record.
   * Reporting a miss is the caller's job here, because the callers phrase
   * that error in their own source-specific terms.
   *
   * A failed call does not propagate out of here, except an unreachable API
   * (ApiUnreachableError), which stops the run: it answers an empty lookup,
   * so every caller's existing not-found handling applies. A transport
   * failure (the call never got the server's answer) is carried on the
   * lookup as a `transport` ImportError: the caller records it once through
   * `ResolvedReferencesService.recordTransportFailure` and tags its misses
   * through `unresolvedError`, so the run ends asking for a re-run. Any other
   * failure is logged and its misses stay data errors.
   */
  async lookupMap(
    kind: ResolvableEntityKind,
    refs: readonly ExternalId[],
  ): Promise<ResolvedReferences> {
    const distinct = new Map<string, ExternalId>();
    for (const ref of refs) {
      distinct.set(this.keyOf(ref), ref);
    }
    const unique = [...distinct.values()];
    if (unique.length === 0) {
      return new ResolvedReferences();
    }
    let resolved: (number | undefined)[];
    try {
      resolved = await this.resolver.resolveBatch(kind, unique);
    } catch (error) {
      this.recorder.rethrowIfApiUnreachable(error);
      const importError = this.importResults.error({
        item: { kind, refCount: unique.length },
        message:
          `Reference lookup for "${kind}" failed for a batch of ` +
          `${unique.length} reference(s): ${this.recorder.messageOf(error)}. ` +
          'Every reference in this batch will be reported as unresolved.',
      });
      if (this.recorder.isTransportFailure(error)) {
        return new ResolvedReferences([], {
          ...importError,
          kind: 'transport',
        });
      }
      console.error(importError.message);
      return new ResolvedReferences();
    }
    const entries: [string, number][] = [];
    resolved.forEach((id, index) => {
      if (id !== undefined) {
        entries.push([this.keyOf(unique[index]), id]);
      }
    });
    return new ResolvedReferences(entries);
  }
}
