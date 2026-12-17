import { Injectable } from '@nestjs/common';

import type { ResolvedReferences } from './resolved-references';
import type { ImportError } from './types';

/**
 * How a `lookupMap` caller reports what its lookup could not resolve. A miss
 * from a lookup that failed in transport is itself a transport failure (a
 * re-run is expected to fix it); a miss from a lookup that succeeded is a
 * data error. Constructor-free, pure decisions, so specs may pass it as a
 * real provider.
 */
@Injectable()
export class ResolvedReferencesService {
  /**
   * The caller's "could not resolve" error, tagged transport when the lookup
   * failed in transport.
   */
  unresolvedError(
    map: ResolvedReferences,
    importError: ImportError,
  ): ImportError {
    return map.failedTransport
      ? { ...importError, kind: 'transport' }
      : importError;
  }

  /**
   * Appends the lookup's batch-level transport error, so the run summary
   * names the actual cause. Call once per `lookupMap` result.
   */
  recordTransportFailure(map: ResolvedReferences, errors: ImportError[]): void {
    if (map.transportError !== undefined) {
      errors.push(map.transportError);
    }
  }
}
