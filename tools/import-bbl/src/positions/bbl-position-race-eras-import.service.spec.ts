import type { CharacteristicFormat } from '@blood-bowl-tracker/domain-enums';
import type { ImportError, ImportResult } from '@blood-bowl-tracker/import';
import {
  BBL_EXTERNAL_SYSTEM_NAME,
  ExternalSystemBootstrapService,
  ImportResultService,
  PositionsImportService,
  ReferenceLookupService,
  ResolvedReferencesService,
} from '@blood-bowl-tracker/import';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';
import { mock, type MockProxy } from 'vitest-mock-extended';

import { type EraConfig, EraConfigService } from '../eras/era-config.service';
import { era } from '../shared/curated-era.test-helpers';
import {
  LOOKUP_TRANSPORT_ERROR,
  mockReferenceLookup,
  mockTransportFailedLookup,
} from '../shared/reference-lookup-mock.test-helpers';
import { BblPositionRaceErasImportService } from './bbl-position-race-eras-import.service';

function makeEra(overrides: Partial<EraConfig> = {}): EraConfig {
  return {
    identity: { name: 'Living rulebook' },
    dates: { autoAssignByDate: true },
    players: { firstPlayerId: 1, autoAssignByPlayerId: true },
    ...overrides,
  };
}

/** A RulesSet record as the rules-sets step returns it; only id/name/passingFormat matter here. */
function makeRulesSet(
  id: number,
  name: string,
  passingFormat: CharacteristicFormat = 'plus',
) {
  return {
    id,
    name,
    moveFormat: 'bare' as const,
    strengthFormat: 'bare' as const,
    agilityFormat: 'plus' as const,
    passingFormat,
    armourFormat: 'plus' as const,
    lastingInjuriesNeverHeal: false,
    createdAt: new Date('2026-01-01'),
  };
}

const rulesSetsByName = new Map([
  ['Living rulebook', makeRulesSet(10, 'Living rulebook', 'absent')],
  ['BB2020', makeRulesSet(20, 'BB2020', 'plus')],
]);

/** The curated eras the eras step hands over, keyed by configured name. */
const erasByName = new Map([
  [
    'Living rulebook',
    era({ name: 'Living rulebook', rulesSetNames: ['Living rulebook'] }),
  ],
]);

/**
 * The canned ImportResult the mocked ImportResultService.result returns.
 * ImportResultService's own `success: errors.length === 0` derivation is
 * covered by packages/import-shared/src/import-result.service.spec.ts; this spec
 * asserts what the service under test *passes to* result() (via
 * `resultArgs()`) and that it returns result()'s value unchanged. The
 * deliberately impossible field values make any leftover assertion that reads
 * the returned object instead of the recorded call arguments fail loudly.
 */
const CANNED_RESULT: ImportResult = {
  success: false,
  imported: -1,
  errors: [{ item: { canned: true }, message: 'canned import result' }],
};

/** The `{ imported, errors }` the service under test handed to ImportResultService.result. */
function resultArgs(importResults: MockProxy<ImportResultService>): {
  imported: number;
  errors: ImportError[];
} {
  return importResults.result.mock.calls[0][0];
}

/** The numeric id the mocked bootstrap assigns to the BBL external system. */
const BBL_SYSTEM_ID = 1;

/** The default era name -> DB id resolution the mocked lookup answers with. */
const eraIdsByName = new Map<string, number>([['Living rulebook', 500]]);

/** The default position `typId-raceBblId` -> DB id resolution the mocked lookup answers with. */
const positionIdsByExternalId = new Map<string, number>([['10-7', 100]]);

interface Mocks {
  positionsImport: MockProxy<PositionsImportService>;
  eraConfig: MockProxy<EraConfigService>;
  importResults: MockProxy<ImportResultService>;
  bootstrap: MockProxy<ExternalSystemBootstrapService>;
  lookup: MockProxy<ReferenceLookupService>;
}

/**
 * Builds the service under test through a TestingModule with every
 * collaborator mocked. ImportResultService.result returns a canned value
 * (see CANNED_RESULT above); tests assert what this service passes to it,
 * not what it computes. `idsByName` seeds the mocked lookup's era resolution
 * (defaulting to `eraIdsByName`); a test wanting different resolution results
 * passes its own map.
 */
async function makeService(
  eras: EraConfig[],
  idsByName: Map<string, number> = eraIdsByName,
): Promise<{ service: BblPositionRaceErasImportService; mocks: Mocks }> {
  const positionsImport = mock<PositionsImportService>();

  const eraConfig = mock<EraConfigService>();
  eraConfig.getEras.mockReturnValue(eras);

  const importResults = mock<ImportResultService>();
  // `error` is a pure identity field copy with no branching or formatting, so
  // there is no algorithm here that can drift out of sync with the real
  // ImportResultService — exempt from the canned-response rule.
  importResults.error.mockImplementation((args) => ({
    item: args.item,
    message: args.message,
  }));
  importResults.result.mockReturnValue(CANNED_RESULT);

  const bootstrap = mock<ExternalSystemBootstrapService>();
  bootstrap.bootstrap.mockResolvedValue({ ok: true, ids: [BBL_SYSTEM_ID] });

  const lookup = mock<ReferenceLookupService>();
  mockReferenceLookup(lookup, {
    era: idsByName,
    position: positionIdsByExternalId,
  });

  const moduleRef = await Test.createTestingModule({
    providers: [
      BblPositionRaceErasImportService,
      { provide: PositionsImportService, useValue: positionsImport },
      { provide: EraConfigService, useValue: eraConfig },
      { provide: ImportResultService, useValue: importResults },
      { provide: ExternalSystemBootstrapService, useValue: bootstrap },
      { provide: ReferenceLookupService, useValue: lookup },
      ResolvedReferencesService,
    ],
  }).compile();

  return {
    service: moduleRef.get(BblPositionRaceErasImportService),
    mocks: { positionsImport, eraConfig, importResults, bootstrap, lookup },
  };
}

describe('BblPositionRaceErasImportService', () => {
  const racesByBblId = new Map<string, { id: number; name: string }>([
    ['7', { id: 7, name: 'Orcs' }],
  ]);

  it('resolves configured eras and position overrides through the api once for the whole run', async () => {
    const { service, mocks } = await makeService([makeEra()]);
    const positionRaceCandidates = new Map([
      [100, { isStarPlayer: true, raceDbIds: new Set([7]) }],
    ]);
    const eraIdsByRaceId = new Map<number, Set<number>>([[7, new Set([500])]]);

    await service.syncPositionRaceEras({
      positionRaceCandidates,
      racesByBblId,
      rulesSetsByName,
      erasByName,
      eraIdsByRaceId,
      positionsUsedByEra: new Set(),
    });

    expect(mocks.lookup.lookupMap).toHaveBeenCalledWith('era', [
      { externalSystemId: BBL_SYSTEM_ID, externalId: 'Living rulebook' },
    ]);
    // makeEra() carries no `positions` overrides, so the batched call still
    // happens (one round trip per run, regardless of whether it finds
    // anything to resolve) but with an empty ref list.
    expect(mocks.lookup.lookupMap).toHaveBeenCalledWith('position', []);
    expect(mocks.lookup.lookupMap).toHaveBeenCalledTimes(2);
  });

  it('resolves position overrides by their typId-raceBblId external id', async () => {
    const eras = [
      makeEra({
        positions: [{ positionId: '10', raceId: '7', available: false }],
      }),
    ];
    const { service, mocks } = await makeService(eras);
    const positionRaceCandidates = new Map([
      [100, { isStarPlayer: false, raceDbIds: new Set([7]) }],
    ]);
    const eraIdsByRaceId = new Map<number, Set<number>>([[7, new Set([500])]]);

    await service.syncPositionRaceEras({
      positionRaceCandidates,
      racesByBblId,
      rulesSetsByName,
      erasByName,
      eraIdsByRaceId,
      positionsUsedByEra: new Set(),
    });

    expect(mocks.lookup.lookupMap).toHaveBeenCalledWith(
      'position',
      expect.arrayContaining([
        { externalSystemId: BBL_SYSTEM_ID, externalId: '10-7' },
      ]),
    );
  });

  it('includes all race_eras of a star player position regardless of usage', async () => {
    const { service, mocks } = await makeService([]);
    const positionRaceCandidates = new Map([
      [100, { isStarPlayer: true, raceDbIds: new Set([7, 9]) }],
    ]);
    const eraIdsByRaceId = new Map<number, Set<number>>([
      [7, new Set([500])],
      [9, new Set([500])],
    ]);
    mocks.positionsImport.syncRaceEras.mockResolvedValue({
      positionId: 100,
      raceEraIds: [1, 2],
    });

    await service.syncPositionRaceEras({
      positionRaceCandidates,
      racesByBblId,
      rulesSetsByName,
      erasByName,
      eraIdsByRaceId,
      positionsUsedByEra: new Set(),
    });

    expect(mocks.positionsImport.syncRaceEras).toHaveBeenCalledWith(
      {
        positionId: 100,
        raceEras: [
          { raceId: 7, eraId: 500 },
          { raceId: 9, eraId: 500 },
        ],
      },
      expect.any(Array),
    );
    const { imported, errors } = resultArgs(mocks.importResults);
    expect(imported).toBe(1);
    expect(errors).toHaveLength(0);
  });

  it('includes a star player position in an era where the race was active but the position went unused', async () => {
    const { service, mocks } = await makeService([]);
    const positionRaceCandidates = new Map([
      [100, { isStarPlayer: true, raceDbIds: new Set([7]) }],
    ]);
    const eraIdsByRaceId = new Map<number, Set<number>>([[7, new Set([500])]]);
    const positionsUsedByEra = new Set<string>();
    mocks.positionsImport.syncRaceEras.mockResolvedValue({
      positionId: 100,
      raceEraIds: [1],
    });

    await service.syncPositionRaceEras({
      positionRaceCandidates,
      racesByBblId,
      rulesSetsByName,
      erasByName,
      eraIdsByRaceId,
      positionsUsedByEra,
    });

    expect(mocks.positionsImport.syncRaceEras).toHaveBeenCalledWith(
      { positionId: 100, raceEras: [{ raceId: 7, eraId: 500 }] },
      expect.any(Array),
    );
  });

  it('includes a regular position in an era where a player used it', async () => {
    const { service, mocks } = await makeService([]);
    const positionRaceCandidates = new Map([
      [100, { isStarPlayer: false, raceDbIds: new Set([7]) }],
    ]);
    const eraIdsByRaceId = new Map<number, Set<number>>([[7, new Set([500])]]);
    const positionsUsedByEra = new Set(['100:500']);
    mocks.positionsImport.syncRaceEras.mockResolvedValue({
      positionId: 100,
      raceEraIds: [1],
    });

    await service.syncPositionRaceEras({
      positionRaceCandidates,
      racesByBblId,
      rulesSetsByName,
      erasByName,
      eraIdsByRaceId,
      positionsUsedByEra,
    });

    expect(mocks.positionsImport.syncRaceEras).toHaveBeenCalledWith(
      { positionId: 100, raceEras: [{ raceId: 7, eraId: 500 }] },
      expect.any(Array),
    );
  });

  it('excludes a regular position from an era where the race was active but the position went unused', async () => {
    const { service, mocks } = await makeService([]);
    const positionRaceCandidates = new Map([
      [100, { isStarPlayer: false, raceDbIds: new Set([7]) }],
    ]);
    const eraIdsByRaceId = new Map<number, Set<number>>([[7, new Set([500])]]);
    const positionsUsedByEra = new Set<string>();
    mocks.positionsImport.syncRaceEras.mockResolvedValue({
      positionId: 100,
      raceEraIds: [],
    });

    await service.syncPositionRaceEras({
      positionRaceCandidates,
      racesByBblId,
      rulesSetsByName,
      erasByName,
      eraIdsByRaceId,
      positionsUsedByEra,
    });

    expect(mocks.positionsImport.syncRaceEras).toHaveBeenCalledWith(
      { positionId: 100, raceEras: [] },
      expect.any(Array),
    );
  });

  it('excludes a regular position from an era where the race had no teams at all', async () => {
    const { service, mocks } = await makeService([]);
    const positionRaceCandidates = new Map([
      [100, { isStarPlayer: false, raceDbIds: new Set([7]) }],
    ]);
    const eraIdsByRaceId = new Map<number, Set<number>>([[7, new Set([500])]]);
    const positionsUsedByEra = new Set<string>();
    mocks.positionsImport.syncRaceEras.mockResolvedValue({
      positionId: 100,
      raceEraIds: [],
    });

    await service.syncPositionRaceEras({
      positionRaceCandidates,
      racesByBblId,
      rulesSetsByName,
      erasByName,
      eraIdsByRaceId,
      positionsUsedByEra,
    });

    // No override, not a star player, no recorded use: absence of teams for
    // the race carries no evidence the position was available, and asserting
    // it anyway produced wrong rows (Halfling positions on Human teams).
    expect(mocks.positionsImport.syncRaceEras).toHaveBeenCalledWith(
      { positionId: 100, raceEras: [] },
      expect.any(Array),
    );
  });

  it('gives no characteristics rules sets for an era with no positive evidence', async () => {
    const { service, mocks } = await makeService([makeEra()]);
    const positionRaceCandidates = new Map([
      [100, { isStarPlayer: false, raceDbIds: new Set([7]) }],
    ]);
    const eraIdsByRaceId = new Map<number, Set<number>>([[7, new Set([500])]]);
    const positionsUsedByEra = new Set<string>();
    mocks.positionsImport.syncRaceEras.mockResolvedValue({
      positionId: 100,
      raceEraIds: [],
    });

    const outcome = await service.syncPositionRaceEras({
      positionRaceCandidates,
      racesByBblId,
      rulesSetsByName,
      erasByName,
      eraIdsByRaceId,
      positionsUsedByEra,
    });

    // syncRaceEras gets no era either: without positive evidence, general
    // race-era availability and characteristics eligibility agree.
    expect(mocks.positionsImport.syncRaceEras).toHaveBeenCalledWith(
      { positionId: 100, raceEras: [] },
      expect.any(Array),
    );
    // The characteristics projection gets nothing: there is no positive
    // evidence (override, star player, or observed use) the position was
    // ever played under this era's rules set.
    expect(outcome.rulesSetIdsByPositionId.has(100)).toBe(false);
  });

  it('excludes an era where a config override says available:false, even though a player used it', async () => {
    const eras = [
      makeEra({
        positions: [{ positionId: '10', raceId: '7', available: false }],
      }),
    ];
    const { service, mocks } = await makeService(eras);
    const positionRaceCandidates = new Map([
      [100, { isStarPlayer: false, raceDbIds: new Set([7]) }],
    ]);
    const eraIdsByRaceId = new Map<number, Set<number>>([[7, new Set([500])]]);
    const positionsUsedByEra = new Set(['100:500']);
    mocks.positionsImport.syncRaceEras.mockResolvedValue({
      positionId: 100,
      raceEraIds: [],
    });

    await service.syncPositionRaceEras({
      positionRaceCandidates,
      racesByBblId,
      rulesSetsByName,
      erasByName,
      eraIdsByRaceId,
      positionsUsedByEra,
    });

    expect(mocks.positionsImport.syncRaceEras).toHaveBeenCalledWith(
      { positionId: 100, raceEras: [] },
      expect.any(Array),
    );
  });

  it('includes an era where a config override says available:true even though the race was active and the position unused', async () => {
    const eras = [
      makeEra({
        positions: [{ positionId: '10', raceId: '7', available: true }],
      }),
    ];
    const { service, mocks } = await makeService(eras);
    const positionRaceCandidates = new Map([
      [100, { isStarPlayer: false, raceDbIds: new Set([7]) }],
    ]);
    const eraIdsByRaceId = new Map<number, Set<number>>([[7, new Set([500])]]);
    const positionsUsedByEra = new Set<string>();
    mocks.positionsImport.syncRaceEras.mockResolvedValue({
      positionId: 100,
      raceEraIds: [1],
    });

    await service.syncPositionRaceEras({
      positionRaceCandidates,
      racesByBblId,
      rulesSetsByName,
      erasByName,
      eraIdsByRaceId,
      positionsUsedByEra,
    });

    expect(mocks.positionsImport.syncRaceEras).toHaveBeenCalledWith(
      { positionId: 100, raceEras: [{ raceId: 7, eraId: 500 }] },
      expect.any(Array),
    );
  });

  it('records an ImportError when an override positionId/raceId does not resolve', async () => {
    const eras = [
      makeEra({
        positions: [{ positionId: '999', raceId: '7', available: false }],
      }),
    ];
    const { service, mocks } = await makeService(eras);
    const positionRaceCandidates = new Map([
      [100, { isStarPlayer: false, raceDbIds: new Set([7]) }],
    ]);
    const eraIdsByRaceId = new Map<number, Set<number>>([[7, new Set([500])]]);
    mocks.positionsImport.syncRaceEras.mockResolvedValue({
      positionId: 100,
      raceEraIds: [],
    });

    await service.syncPositionRaceEras({
      positionRaceCandidates,
      racesByBblId,
      rulesSetsByName,
      erasByName,
      eraIdsByRaceId,
      positionsUsedByEra: new Set(),
    });

    const { errors } = resultArgs(mocks.importResults);
    expect(errors).toHaveLength(1);
    expect(errors[0]?.message).toContain('999');
    expect(errors[0]?.item).toEqual({
      positionId: '999',
      raceId: '7',
      available: false,
      era: 'Living rulebook',
    });
  });

  it('records an ImportError when an override race bblId does not resolve', async () => {
    const eras = [
      makeEra({
        positions: [
          { positionId: '10', raceId: 'unknown-race', available: false },
        ],
      }),
    ];
    const { service, mocks } = await makeService(eras);
    const positionRaceCandidates = new Map([
      [100, { isStarPlayer: false, raceDbIds: new Set([7]) }],
    ]);
    const eraIdsByRaceId = new Map<number, Set<number>>([[7, new Set([500])]]);
    mocks.positionsImport.syncRaceEras.mockResolvedValue({
      positionId: 100,
      raceEraIds: [],
    });

    await service.syncPositionRaceEras({
      positionRaceCandidates,
      racesByBblId,
      rulesSetsByName,
      erasByName,
      eraIdsByRaceId,
      positionsUsedByEra: new Set(),
    });

    const { errors } = resultArgs(mocks.importResults);
    expect(errors).toHaveLength(1);
    expect(errors[0]?.message).toContain('unknown-race');
    expect(errors[0]?.item).toEqual({
      positionId: '10',
      raceId: 'unknown-race',
      available: false,
      era: 'Living rulebook',
    });
  });

  it('records an ImportError when an override containing era name does not resolve', async () => {
    const eras = [
      makeEra({
        identity: { name: 'Unknown era' },
        positions: [{ positionId: '10', raceId: '7', available: false }],
      }),
    ];
    const { service, mocks } = await makeService(eras);
    const positionRaceCandidates = new Map([
      [100, { isStarPlayer: false, raceDbIds: new Set([7]) }],
    ]);
    const eraIdsByRaceId = new Map<number, Set<number>>([[7, new Set([500])]]);
    mocks.positionsImport.syncRaceEras.mockResolvedValue({
      positionId: 100,
      raceEraIds: [],
    });

    await service.syncPositionRaceEras({
      positionRaceCandidates,
      racesByBblId,
      rulesSetsByName,
      erasByName,
      eraIdsByRaceId,
      positionsUsedByEra: new Set(),
    });

    const { errors } = resultArgs(mocks.importResults);
    expect(errors).toHaveLength(1);
    expect(errors[0]?.message).toContain('Unknown era');
    expect(errors[0]?.item).toEqual({
      positionId: '10',
      raceId: '7',
      available: false,
      era: 'Unknown era',
    });
  });

  it('records one error and imports nothing when external system bootstrap fails', async () => {
    const { service, mocks } = await makeService([makeEra()]);
    mocks.bootstrap.bootstrap.mockResolvedValue({
      ok: false,
      error: {
        item: { externalSystems: [BBL_EXTERNAL_SYSTEM_NAME] },
        message: 'Failed to upsert external system: network timeout',
      },
    });
    const positionRaceCandidates = new Map([
      [100, { isStarPlayer: true, raceDbIds: new Set([7]) }],
    ]);
    const eraIdsByRaceId = new Map<number, Set<number>>([[7, new Set([500])]]);

    await service.syncPositionRaceEras({
      positionRaceCandidates,
      racesByBblId,
      rulesSetsByName,
      erasByName,
      eraIdsByRaceId,
      positionsUsedByEra: new Set(),
    });

    const { imported, errors } = resultArgs(mocks.importResults);
    expect(imported).toBe(0);
    expect(errors).toHaveLength(1);
    expect(errors[0].message).toBe(
      'Failed to upsert external system: network timeout',
    );
    expect(mocks.positionsImport.syncRaceEras).not.toHaveBeenCalled();
    expect(mocks.lookup.lookupMap).not.toHaveBeenCalled();
  });

  it('returns the ImportResult built by ImportResultService unchanged', async () => {
    const { service } = await makeService([]);
    const positionRaceCandidates = new Map([
      [100, { isStarPlayer: true, raceDbIds: new Set([7]) }],
    ]);
    const eraIdsByRaceId = new Map<number, Set<number>>([[7, new Set([500])]]);

    const { result } = await service.syncPositionRaceEras({
      positionRaceCandidates,
      racesByBblId,
      rulesSetsByName,
      erasByName,
      eraIdsByRaceId,
      positionsUsedByEra: new Set(),
    });

    expect(result).toBe(CANNED_RESULT);
  });

  it('returns every rules set of a multi-rules-set era for an available position', async () => {
    const eras = [makeEra()];
    const { service, mocks } = await makeService(eras);
    mocks.positionsImport.syncRaceEras.mockResolvedValue({
      positionId: 100,
      raceEraIds: [1],
    });

    const outcome = await service.syncPositionRaceEras({
      positionRaceCandidates: new Map([
        [100, { isStarPlayer: true, raceDbIds: new Set([7]) }],
      ]),
      racesByBblId,
      rulesSetsByName,
      erasByName: new Map([
        [
          'Living rulebook',
          era({
            name: 'Living rulebook',
            rulesSetNames: ['Living rulebook', 'BB2020'],
          }),
        ],
      ]),
      eraIdsByRaceId: new Map([[7, new Set([500])]]),
      positionsUsedByEra: new Set(),
    });

    expect(outcome.rulesSetIdsByPositionId).toEqual(
      new Map([[100, new Set([10, 20])]]),
    );
  });

  it('gives no characteristics rules sets for an era the eras step did not return', async () => {
    const { service, mocks } = await makeService([makeEra()]);
    mocks.positionsImport.syncRaceEras.mockResolvedValue({
      positionId: 100,
      raceEraIds: [1],
    });

    const outcome = await service.syncPositionRaceEras({
      positionRaceCandidates: new Map([
        [100, { isStarPlayer: true, raceDbIds: new Set([7]) }],
      ]),
      racesByBblId,
      rulesSetsByName,
      erasByName: new Map(),
      eraIdsByRaceId: new Map([[7, new Set([500])]]),
      positionsUsedByEra: new Set(),
    });

    expect(outcome.rulesSetIdsByPositionId.size).toBe(0);
    expect(resultArgs(mocks.importResults).errors).toEqual([]);
  });

  it('omits a position with no determined availability', async () => {
    const { service } = await makeService([makeEra()]);

    const outcome = await service.syncPositionRaceEras({
      positionRaceCandidates: new Map([
        [100, { isStarPlayer: false, raceDbIds: new Set([7]) }],
      ]),
      racesByBblId,
      rulesSetsByName,
      erasByName,
      // The race is in no era at all, so no raceEras are produced.
      eraIdsByRaceId: new Map(),
      positionsUsedByEra: new Set(),
    });

    expect(outcome.rulesSetIdsByPositionId.size).toBe(0);
  });

  it('records a per-position error when an era names an unimported rules set', async () => {
    const eras = [makeEra()];
    const { service, mocks } = await makeService(eras);
    mocks.positionsImport.syncRaceEras.mockResolvedValue({
      positionId: 100,
      raceEraIds: [1],
    });

    const outcome = await service.syncPositionRaceEras({
      positionRaceCandidates: new Map([
        [100, { isStarPlayer: true, raceDbIds: new Set([7]) }],
      ]),
      racesByBblId,
      rulesSetsByName,
      erasByName: new Map([
        [
          'Living rulebook',
          era({ name: 'Living rulebook', rulesSetNames: ['Nonexistent'] }),
        ],
      ]),
      eraIdsByRaceId: new Map([[7, new Set([500])]]),
      positionsUsedByEra: new Set(),
    });

    expect(outcome.rulesSetIdsByPositionId.size).toBe(0);
    expect(resultArgs(mocks.importResults).errors).toEqual([
      {
        item: { positionId: 100, rulesSets: ['Nonexistent'] },
        message:
          'Could not resolve rules set(s) "Nonexistent" for position 100: not upserted by the rules sets step',
      },
    ]);
  });

  it('counts a position whose race-era sync was rejected as not imported, keeping its error and syncing the rest', async () => {
    // PositionsImportService.syncRaceEras records a rejected call -- here the
    // server's BAD_REQUEST for a pair with no race_eras row -- into the
    // errors list it is handed and answers undefined.
    const rejection: ImportError = {
      item: { positionId: 100 },
      message:
        'Failed to sync race eras for position 100: Race 7 is not available in era 500 (no race_eras row), so position 100 cannot be made available there',
    };
    const { service, mocks } = await makeService([makeEra()]);
    mocks.positionsImport.syncRaceEras
      .mockImplementationOnce((_data, errors) => {
        errors.push(rejection);
        return Promise.resolve(undefined);
      })
      .mockResolvedValueOnce({ positionId: 110, raceEraIds: [2] });

    await service.syncPositionRaceEras({
      positionRaceCandidates: new Map([
        [100, { isStarPlayer: true, raceDbIds: new Set([7]) }],
        [110, { isStarPlayer: true, raceDbIds: new Set([7]) }],
      ]),
      racesByBblId,
      rulesSetsByName,
      erasByName,
      eraIdsByRaceId: new Map([[7, new Set([500])]]),
      positionsUsedByEra: new Set(),
    });

    expect(mocks.positionsImport.syncRaceEras).toHaveBeenCalledTimes(2);
    expect(resultArgs(mocks.importResults)).toEqual({
      imported: 1,
      errors: [rejection],
    });
  });

  it('bootstraps the BBL external system with a failure message prefix', async () => {
    const { service, mocks } = await makeService([makeEra()]);

    await service.syncPositionRaceEras({
      positionRaceCandidates: new Map(),
      racesByBblId,
      rulesSetsByName,
      erasByName,
      eraIdsByRaceId: new Map(),
      positionsUsedByEra: new Set(),
    });

    expect(mocks.bootstrap.bootstrap).toHaveBeenCalledWith(
      [{ name: BBL_EXTERNAL_SYSTEM_NAME, category: 'imported_data_source' }],
      'Failed to upsert external system: ',
    );
  });

  it('applies the override of each era for one position independently', async () => {
    const eras = [
      makeEra({
        positions: [{ positionId: '10', raceId: '7', available: false }],
      }),
      makeEra({
        identity: { name: 'Second era' },
        positions: [{ positionId: '10', raceId: '7', available: true }],
      }),
    ];
    const { service, mocks } = await makeService(
      eras,
      new Map([
        ['Living rulebook', 500],
        ['Second era', 501],
      ]),
    );
    mocks.positionsImport.syncRaceEras.mockResolvedValue({
      positionId: 100,
      raceEraIds: [1],
    });

    await service.syncPositionRaceEras({
      positionRaceCandidates: new Map([
        [100, { isStarPlayer: false, raceDbIds: new Set([7]) }],
      ]),
      racesByBblId,
      rulesSetsByName,
      erasByName,
      eraIdsByRaceId: new Map([[7, new Set([500, 501])]]),
      // Era 500 is used but overridden unavailable; era 501 is unused but
      // overridden available.
      positionsUsedByEra: new Set(['100:500']),
    });

    expect(mocks.positionsImport.syncRaceEras).toHaveBeenCalledWith(
      { positionId: 100, raceEras: [{ raceId: 7, eraId: 501 }] },
      expect.any(Array),
    );
  });

  it('lists every unimported rules set of an era in one per-position error', async () => {
    const { service, mocks } = await makeService([makeEra()]);
    mocks.positionsImport.syncRaceEras.mockResolvedValue({
      positionId: 100,
      raceEraIds: [1],
    });

    await service.syncPositionRaceEras({
      positionRaceCandidates: new Map([
        [100, { isStarPlayer: true, raceDbIds: new Set([7]) }],
      ]),
      racesByBblId,
      rulesSetsByName,
      erasByName: new Map([
        [
          'Living rulebook',
          era({
            name: 'Living rulebook',
            rulesSetNames: ['Nonexistent', 'Also missing'],
          }),
        ],
      ]),
      eraIdsByRaceId: new Map([[7, new Set([500])]]),
      positionsUsedByEra: new Set(),
    });

    expect(resultArgs(mocks.importResults).errors).toEqual([
      {
        item: { positionId: 100, rulesSets: ['Nonexistent', 'Also missing'] },
        message:
          'Could not resolve rules set(s) "Nonexistent", "Also missing" for position 100: not upserted by the rules sets step',
      },
    ]);
  });

  describe('when a reference lookup failed in transport', () => {
    const overrideEra = (positionId: string) => [
      makeEra({
        positions: [{ positionId, raceId: '7', available: false }],
      }),
    ];

    async function syncWith(
      eras: EraConfig[],
      failedKinds: ('era' | 'position')[],
    ): Promise<ImportError[]> {
      const { service, mocks } = await makeService(eras);
      mockTransportFailedLookup(mocks.lookup, failedKinds);
      await service.syncPositionRaceEras({
        positionRaceCandidates: new Map([
          [100, { isStarPlayer: false, raceDbIds: new Set([7]) }],
        ]),
        racesByBblId,
        rulesSetsByName,
        erasByName,
        eraIdsByRaceId: new Map([[7, new Set([500])]]),
        positionsUsedByEra: new Set(),
      });
      return resultArgs(mocks.importResults).errors;
    }

    it('records the era lookup transport failure and tags the override miss transport', async () => {
      const errors = await syncWith(overrideEra('10'), ['era']);

      expect(errors[0]).toEqual(LOOKUP_TRANSPORT_ERROR);
      expect(errors).toContainEqual(
        expect.objectContaining({
          message: expect.stringContaining(
            'Could not resolve positions override',
          ) as string,
          kind: 'transport',
        }),
      );
    });

    it('records the position lookup transport failure and tags the override miss transport', async () => {
      const errors = await syncWith(overrideEra('10'), ['position']);

      expect(errors[0]).toEqual(LOOKUP_TRANSPORT_ERROR);
      expect(errors).toContainEqual(
        expect.objectContaining({
          message: expect.stringContaining(
            'Could not resolve positions override',
          ) as string,
          kind: 'transport',
        }),
      );
    });

    it('keeps an override miss from a successful position lookup a data error while the era lookup failed', async () => {
      const errors = await syncWith(overrideEra('999'), ['era']);

      const miss = errors.find((e) =>
        e.message.includes('Could not resolve positions override'),
      );
      expect(miss).toBeDefined();
      expect(miss?.kind).toBeUndefined();
    });

    it('keeps an override whose era is missing from a successful lookup a data error while the position lookup failed', async () => {
      const errors = await syncWith(
        [
          makeEra({
            identity: { name: 'Unknown era' },
            positions: [{ positionId: '10', raceId: '7', available: false }],
          }),
        ],
        ['position'],
      );

      expect(errors[0]).toEqual(LOOKUP_TRANSPORT_ERROR);
      const miss = errors.find((e) =>
        e.message.includes('Could not resolve positions override'),
      );
      expect(miss).toBeDefined();
      expect(miss?.kind).toBeUndefined();
    });

    it('keeps an override naming an unknown race a data error while the position lookup failed', async () => {
      const errors = await syncWith(
        [
          makeEra({
            positions: [
              { positionId: '10', raceId: 'unknown-race', available: false },
            ],
          }),
        ],
        ['position'],
      );

      expect(errors[0]).toEqual(LOOKUP_TRANSPORT_ERROR);
      const miss = errors.find((e) =>
        e.message.includes('Could not resolve positions override'),
      );
      expect(miss).toBeDefined();
      expect(miss?.kind).toBeUndefined();
    });
  });
});
