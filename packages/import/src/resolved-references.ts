import type { ImportError } from './types';

/**
 * What `ReferenceLookupService.lookupMap` answers: the refs that resolved,
 * keyed by `ReferenceLookupService.keyOf`. A `Map` so callers keep using
 * `.get` and `.size`. When the batched call never got the server's answer,
 * the map is empty and carries that batch's transport error, so a caller can
 * tell "not in the database" (data) from "never asked successfully"
 * (transport) through `ResolvedReferencesService`.
 */
export class ResolvedReferences extends Map<string, number> {
  readonly transportError: ImportError | undefined;

  constructor(
    entries: Iterable<readonly [string, number]> = [],
    transportError?: ImportError,
  ) {
    super(entries);
    this.transportError = transportError;
  }

  /** True when the lookup failed with a transport failure. */
  get failedTransport(): boolean {
    return this.transportError !== undefined;
  }
}
