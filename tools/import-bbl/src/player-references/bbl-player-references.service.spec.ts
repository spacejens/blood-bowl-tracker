import type { ImportError } from '@blood-bowl-tracker/import';
import {
  ExternalSystemBootstrapService,
  ImportResultService,
  PlayerLookupService,
} from '@blood-bowl-tracker/import';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';
import { mock } from 'vitest-mock-extended';

import type { BblPlayerReferences } from './bbl-player-references.service';
import { BblPlayerReferencesService } from './bbl-player-references.service';
import { BblReferencedPidsService } from './bbl-referenced-pids.service';

const BBL_SYSTEM_ID = 5;
const COLLECT_ERROR: ImportError = { item: {}, message: 'page unreadable' };
const LOOKUP_ERROR: ImportError = {
  item: { kind: 'player', refCount: 1 },
  message: 'lookup failed',
  kind: 'transport',
};

interface Seed {
  neededPids?: string[];
  collectErrors?: ImportError[];
  /** Lookup answers, aligned with the refs the service sends. */
  found?: ({ id: number; teamEraId: number; eraId: number } | undefined)[];
  lookupErrors?: ImportError[];
  bootstrapFails?: boolean;
}

async function makeService(seed: Seed = {}) {
  const referencedPids = mock<BblReferencedPidsService>();
  referencedPids.collect.mockImplementation((errors) => {
    errors.push(...(seed.collectErrors ?? []));
    return Promise.resolve(new Set(seed.neededPids ?? []));
  });
  const playerLookup = mock<PlayerLookupService>();
  playerLookup.lookupMany.mockImplementation((_refs, errors) => {
    errors.push(...(seed.lookupErrors ?? []));
    return Promise.resolve(seed.found ?? []);
  });
  const bootstrap = mock<ExternalSystemBootstrapService>();
  bootstrap.bootstrap.mockResolvedValue(
    seed.bootstrapFails === true
      ? { ok: false, error: { item: {}, message: 'bootstrap failed' } }
      : { ok: true, ids: [BBL_SYSTEM_ID] },
  );
  const moduleRef = await Test.createTestingModule({
    providers: [
      BblPlayerReferencesService,
      // Constructor-free and pure; its own docs allow a real provider.
      ImportResultService,
      { provide: BblReferencedPidsService, useValue: referencedPids },
      { provide: PlayerLookupService, useValue: playerLookup },
      { provide: ExternalSystemBootstrapService, useValue: bootstrap },
    ],
  }).compile();
  return {
    service: moduleRef.get(BblPlayerReferencesService),
    playerLookup,
    bootstrap,
  };
}

function imported(): BblPlayerReferences {
  return {
    playerIdsByPid: new Map([['1', 101]]),
    teamEraIdsByPid: new Map([['1', 201]]),
    eraIdsByPid: new Map([['1', 301]]),
  };
}

describe('BblPlayerReferencesService', () => {
  it('adds a database-only player to all three maps', async () => {
    const { service, playerLookup } = await makeService({
      neededPids: ['2'],
      found: [{ id: 102, teamEraId: 202, eraId: 302 }],
    });

    const outcome = await service.completePlayerReferences(imported());

    expect(playerLookup.lookupMany).toHaveBeenCalledWith(
      [{ externalSystemId: BBL_SYSTEM_ID, externalId: '2' }],
      expect.any(Array),
    );
    expect(outcome.playerIdsByPid.get('2')).toBe(102);
    expect(outcome.teamEraIdsByPid.get('2')).toBe(202);
    expect(outcome.eraIdsByPid.get('2')).toBe(302);
    expect(outcome.result).toEqual({ success: true, imported: 0, errors: [] });
  });

  it('keeps a run-imported entry and never looks it up', async () => {
    const { service, playerLookup } = await makeService({
      neededPids: ['1', '2'],
      found: [{ id: 102, teamEraId: 202, eraId: 302 }],
    });

    const outcome = await service.completePlayerReferences(imported());

    expect(playerLookup.lookupMany).toHaveBeenCalledWith(
      [{ externalSystemId: BBL_SYSTEM_ID, externalId: '2' }],
      expect.any(Array),
    );
    expect(outcome.playerIdsByPid.get('1')).toBe(101);
    expect(outcome.teamEraIdsByPid.get('1')).toBe(201);
    expect(outcome.eraIdsByPid.get('1')).toBe(301);
  });

  it('leaves a pid found nowhere absent from every map', async () => {
    const { service } = await makeService({
      neededPids: ['9'],
      found: [undefined],
    });

    const outcome = await service.completePlayerReferences(imported());

    expect(outcome.playerIdsByPid.has('9')).toBe(false);
    expect(outcome.teamEraIdsByPid.has('9')).toBe(false);
    expect(outcome.eraIdsByPid.has('9')).toBe(false);
  });

  it('reports a failed lookup in its result', async () => {
    const { service } = await makeService({
      neededPids: ['2'],
      found: [undefined],
      lookupErrors: [LOOKUP_ERROR],
    });

    const outcome = await service.completePlayerReferences(imported());

    expect(outcome.result).toEqual({
      success: false,
      imported: 0,
      errors: [LOOKUP_ERROR],
    });
  });

  it('carries the collector errors into its result', async () => {
    const { service } = await makeService({ collectErrors: [COLLECT_ERROR] });

    const outcome = await service.completePlayerReferences(imported());

    expect(outcome.result.errors).toEqual([COLLECT_ERROR]);
  });

  it('makes no lookup and no bootstrap when every needed pid was imported', async () => {
    const { service, playerLookup, bootstrap } = await makeService({
      neededPids: ['1'],
    });

    const outcome = await service.completePlayerReferences(imported());

    expect(playerLookup.lookupMany).not.toHaveBeenCalled();
    expect(bootstrap.bootstrap).not.toHaveBeenCalled();
    expect(outcome.playerIdsByPid).toEqual(imported().playerIdsByPid);
  });

  it('reports a failed bootstrap and returns the imported maps unchanged', async () => {
    const { service, playerLookup } = await makeService({
      neededPids: ['2'],
      bootstrapFails: true,
    });

    const outcome = await service.completePlayerReferences(imported());

    expect(playerLookup.lookupMany).not.toHaveBeenCalled();
    expect(outcome.playerIdsByPid).toEqual(imported().playerIdsByPid);
    expect(outcome.result.errors).toEqual([
      { item: {}, message: 'bootstrap failed' },
    ]);
  });

  it('does not mutate the maps it was handed', async () => {
    const { service } = await makeService({
      neededPids: ['2'],
      found: [{ id: 102, teamEraId: 202, eraId: 302 }],
    });
    const input = imported();

    await service.completePlayerReferences(input);

    expect(input.playerIdsByPid.has('2')).toBe(false);
    expect(input.teamEraIdsByPid.has('2')).toBe(false);
    expect(input.eraIdsByPid.has('2')).toBe(false);
  });
});
