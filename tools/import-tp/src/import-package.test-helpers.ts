import type { Era } from '@blood-bowl-tracker/api-contract';
import type {
  ImportError,
  ResolvableEntityKind,
} from '@blood-bowl-tracker/import';
import {
  ImportResultService,
  NameExternalIdService,
  ReferenceLookupService,
  ResolvedReferences,
} from '@blood-bowl-tracker/import';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import type { EraDataConfig } from './eras/era-data-config.service';
import { EraDataConfigService } from './eras/era-data-config.service';

/**
 * A `MockProxy<ImportResultService>` whose `error` returns the item/message it
 * was given. That method is a pure identity field copy with no branching or
 * formatting, so there is no algorithm here that can drift out of sync with
 * the real ImportResultService (see
 * `packages/import-shared/src/import-result.service.ts`) — it is exempt from the
 * canned-response rule. `result`, which derives `success`, is deliberately
 * *not* stubbed here: each spec cans its own ImportResult and asserts what it
 * passed to `result`.
 */
export function mockImportResultService(): MockProxy<ImportResultService> {
  const importResults = mock<ImportResultService>();
  importResults.error.mockImplementation(({ item, message }) => ({
    item,
    message,
  }));
  return importResults;
}

/**
 * A `MockProxy<NameExternalIdService>` whose seven `forX(name)` methods return
 * the name they were given. Those are pure identity passthroughs with nothing
 * computed or formatted, so there is no algorithm to drift out of sync with
 * the real NameExternalIdService (see
 * `packages/import-shared/src/name-external-id.service.ts`) — they are exempt from
 * the canned-response rule. `forPosition`, which concatenates a
 * `"raceName: positionName"` template, is deliberately *not* stubbed here:
 * the one spec that needs it cans a value per test.
 */
export function mockNameExternalIdService(): MockProxy<NameExternalIdService> {
  const nameExternalId = mock<NameExternalIdService>();
  nameExternalId.forCoach.mockImplementation((name) => name);
  nameExternalId.forEra.mockImplementation((name) => name);
  nameExternalId.forLeague.mockImplementation((name) => name);
  nameExternalId.forRulesSet.mockImplementation((name) => name);
  nameExternalId.forTeam.mockImplementation((name) => name);
  nameExternalId.forRace.mockImplementation((name) => name);
  nameExternalId.forStarPosition.mockImplementation((name) => name);
  return nameExternalId;
}

/**
 * A curated era as the eras step's upsert answers with it: the catalog's
 * dates and rules sets, which the importer reads back instead of declaring
 * them in its own config. Pass overrides for the fields a test cares about.
 */
export function curatedEra(overrides: Partial<Era> = {}): Era {
  return {
    id: 1,
    name: 'Third era',
    leagueId: 1,
    rulesSetIds: [],
    rulesSetNames: [],
    startDate: '2023-06-15',
    endDate: null,
    createdAt: new Date(0),
    ...overrides,
  };
}

/**
 * A `MockProxy<EraDataConfigService>` whose `getEras()` returns one dummy
 * `EraDataConfig` entry per name (only `name` matters to the services under
 * test here -- they enumerate era *names* to build the reference-lookup
 * batch; `dataSubdir` is never read). Consumed alongside
 * `mockReferenceLookupService` below.
 */
export function mockEraDataConfigService(
  names: string[],
): MockProxy<EraDataConfigService> {
  const eraDataConfig = mock<EraDataConfigService>();
  const eras: EraDataConfig[] = names.map((name) => ({
    name,
    dataSubdir: name,
  }));
  eraDataConfig.getEras.mockReturnValue(eras);
  return eraDataConfig;
}

/**
 * Stubs a mocked `ReferenceLookupService`'s `keyOf` with a made-up key
 * format that is deliberately *unlike* the real one. Nothing asserts on the
 * literal value: the key is only an internal correlation id between this
 * stub and whichever `lookupMap` stub the same test configures. Keeping the
 * format visibly different from production's guarantees no test can quietly
 * depend on the real derivation -- every test must build its expected keys
 * by calling `lookup.keyOf({ ... })`, never by writing a key out by hand.
 */
export function mockKeyOf(lookup: MockProxy<ReferenceLookupService>): void {
  lookup.keyOf.mockImplementation(
    (ref) => `${ref.externalId}::${ref.externalSystemId}`,
  );
}

/**
 * A `MockProxy<ReferenceLookupService>` whose `keyOf` is stubbed by
 * `mockKeyOf` (a made-up, non-production key format used purely as a
 * correlation id with the `lookupMap` stub below) and whose
 * `lookupMap(kind, ...)` resolves from a plain external-id -> DB-id map per
 * kind, keyed under `tpSystemId`. `era` always comes from `eraIdsByName`;
 * `race`/`coach`/`position`/`competition`/`rulesSet` come from `extra`'s
 * matching map when supplied. A kind with no map (or an id the map doesn't
 * declare) resolves to nothing, matching a real unresolved reference.
 *
 * Limitation: the returned `lookupMap` stub ignores its `refs` argument
 * entirely and always answers every entry declared for the requested
 * `kind` — so a service that requests the *wrong* references (e.g. the
 * wrong external id, or omits one it should have asked for) still gets ids
 * back here. Only an explicit
 * `expect(lookup.lookupMap).toHaveBeenCalledWith(...)` assertion in the
 * test itself catches that class of bug; add one when the request shape
 * matters to what's being tested.
 */
export function mockReferenceLookupService(
  eraIdsByName: Map<string, number>,
  tpSystemId: number,
  extra?: {
    raceIdsByCode?: Map<string, number>;
    coachIdsByTpId?: Map<string, number>;
    positionIdsByExternalId?: Map<string, number>;
    competitionIdsByExternalId?: Map<string, number>;
    rulesSetIdsByName?: Map<string, number>;
  },
): MockProxy<ReferenceLookupService> {
  const lookup = mock<ReferenceLookupService>();
  mockKeyOf(lookup);
  const idsByExternalIdByKind: Record<string, Map<string, number>> = {
    era: eraIdsByName,
    race: extra?.raceIdsByCode ?? new Map<string, number>(),
    coach: extra?.coachIdsByTpId ?? new Map<string, number>(),
    position: extra?.positionIdsByExternalId ?? new Map<string, number>(),
    competition: extra?.competitionIdsByExternalId ?? new Map<string, number>(),
    rulesSet: extra?.rulesSetIdsByName ?? new Map<string, number>(),
  };
  lookup.lookupMap.mockImplementation((kind) => {
    const idsByExternalId =
      idsByExternalIdByKind[kind] ?? new Map<string, number>();
    const map = new ResolvedReferences();
    for (const [externalId, id] of idsByExternalId) {
      map.set(lookup.keyOf({ externalSystemId: tpSystemId, externalId }), id);
    }
    return Promise.resolve(map);
  });
  return lookup;
}

/** The canned batch-level error a `mockTransportFailedLookup` lookup carries. */
export const LOOKUP_TRANSPORT_ERROR: ImportError = {
  item: { lookup: 'canned' },
  message: 'Reference lookup failed: fetch failed',
  kind: 'transport',
};

/**
 * Test-only helper. Do not import from production code.
 *
 * Makes the mocked `lookupMap` answer an empty lookup carrying
 * `LOOKUP_TRANSPORT_ERROR` for each of `kinds`, as a batch whose call never
 * got the server's answer does; every other kind keeps the answer the
 * mock was configured with before. Call after `mockReferenceLookupService`.
 */
export function mockTransportFailedLookup(
  lookup: MockProxy<ReferenceLookupService>,
  kinds: readonly ResolvableEntityKind[],
): void {
  const previous = lookup.lookupMap.getMockImplementation();
  lookup.lookupMap.mockImplementation((kind, refs) =>
    kinds.includes(kind)
      ? Promise.resolve(new ResolvedReferences([], LOOKUP_TRANSPORT_ERROR))
      : (previous?.(kind, refs) ?? Promise.resolve(new ResolvedReferences())),
  );
}

/**
 * Realigns a `vi.fn()` test double's static type to the exact function
 * signature a `MockProxy` method's `mockImplementation()` requires.
 *
 * `vi.fn()` called without an explicit generic parameter produces a
 * `Mock<Constructable | Procedure>`, whose intersection-typed call/construct
 * signatures are not structurally assignable to *any* concrete function
 * type (not even a generic `(...args: never[]) => unknown`) — TypeScript
 * needs an explicit escape hatch here, not a narrower structural type. Every
 * spec's `vi.fn()` double is still fully configured via
 * `mockResolvedValue`/`mockImplementation` at its own call site and behaves
 * correctly at runtime; this only realigns its *static* type, narrowly and
 * in one documented place, instead of scattering a bare `as X` cast through
 * each spec.
 */
export function asProviderMethod<F>(fn: unknown): F {
  return fn as F;
}
