import type { ImportError } from '@blood-bowl-tracker/import';
import {
  ExternalSystemBootstrapService,
  ImportResultService,
  LeaguesImportService,
  NameExternalIdService,
  TP_EXTERNAL_SYSTEM,
  TP_EXTERNAL_SYSTEM_NAME,
} from '@blood-bowl-tracker/import';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import type { Mock, MockInstance } from 'vitest';
import { describe, expect, it, vi } from 'vitest';
import { mock } from 'vitest-mock-extended';

import { LeagueConfigService } from './league-config.service';
import { TpLeaguesImportService } from './tp-leagues-import.service';

interface MakeServiceOptions {
  getLeagueName: () => string;
  bootstrap: Mock<ExternalSystemBootstrapService['bootstrap']>;
  upsert: Mock<LeaguesImportService['upsert']>;
}

type LeagueRecord = Awaited<ReturnType<LeaguesImportService['upsert']>>;

/** A full upsert result for the tests that only care about a league's identity. */
function leagueRecord(id: number, name: string): NonNullable<LeagueRecord> {
  return {
    id,
    name,
    createdAt: new Date('2024-01-01T00:00:00Z'),
    created: true,
  };
}

type ResultSpy = MockInstance<ImportResultService['result']>;

/** The `{ imported, errors }` the service under test handed to ImportResultService.result. */
function resultArgs(resultSpy: ResultSpy): {
  imported: number;
  errors: ImportError[];
} {
  return defined(resultSpy.mock.calls[0]?.[0]);
}

async function makeService({
  getLeagueName,
  bootstrap,
  upsert,
}: MakeServiceOptions): Promise<{
  service: TpLeaguesImportService;
  resultSpy: ResultSpy;
}> {
  const leagueConfig = mock<LeagueConfigService>();
  leagueConfig.getLeagueName.mockImplementation(getLeagueName);
  const leaguesImport = mock<LeaguesImportService>();
  leaguesImport.upsert.mockImplementation(upsert);
  const externalSystemBootstrap = mock<ExternalSystemBootstrapService>();
  externalSystemBootstrap.bootstrap.mockImplementation(bootstrap);

  const moduleRef = await Test.createTestingModule({
    providers: [
      TpLeaguesImportService,
      { provide: LeagueConfigService, useValue: leagueConfig },
      { provide: LeaguesImportService, useValue: leaguesImport },
      {
        provide: ExternalSystemBootstrapService,
        useValue: externalSystemBootstrap,
      },
      // Pure and constructor-free (CLAUDE.md carve-out): these run for real.
      NameExternalIdService,
      ImportResultService,
    ],
  }).compile();
  return {
    service: moduleRef.get(TpLeaguesImportService),
    resultSpy: vi.spyOn(moduleRef.get(ImportResultService), 'result'),
  };
}

describe('TpLeaguesImportService', () => {
  it('attaches the TP id to the curated league, found by its Name id, sending no name', async () => {
    const bootstrap = vi
      .fn<ExternalSystemBootstrapService['bootstrap']>()
      .mockResolvedValue({ ok: true, ids: [1, 2] });
    const upsert = vi
      .fn<LeaguesImportService['upsert']>()
      .mockResolvedValue(leagueRecord(10, 'tLoEG'));
    const { service, resultSpy } = await makeService({
      getLeagueName: () => 'tLoEG',
      bootstrap,
      upsert,
    });

    await service.importLeague();

    const { imported, errors } = resultArgs(resultSpy);
    expect(imported).toBe(1);
    expect(errors).toEqual([]);
    expect(bootstrap).toHaveBeenCalledWith([
      TP_EXTERNAL_SYSTEM,
      { name: 'Name', category: 'bookkeeping' },
    ]);
    // The Name id is batch 001's, so the TP league lands on the curated
    // tLoEG row whether or not the BBL importer ran first.
    expect(upsert).toHaveBeenCalledWith(
      {
        externalIds: [
          { externalSystemId: 2, externalId: 'tLoEG' },
          { externalSystemId: 1, externalId: 'tLoEG' },
        ],
      },
      expect.any(Array),
    );
  });

  it('keeps only the upsert error for a league missing from the catalog', async () => {
    const bootstrap = vi
      .fn<ExternalSystemBootstrapService['bootstrap']>()
      .mockResolvedValue({ ok: true, ids: [1, 2] });
    const missingField = {
      item: { externalIds: [] },
      message: 'Failed to import league "Unknown": name is required',
    };
    const upsert = vi
      .fn<LeaguesImportService['upsert']>()
      .mockImplementation((_data: unknown, errors: unknown[]) => {
        errors.push(missingField);
        return Promise.resolve(undefined);
      });
    const { service, resultSpy } = await makeService({
      getLeagueName: () => 'Unknown',
      bootstrap,
      upsert,
    });

    await service.importLeague();

    expect(resultArgs(resultSpy)).toEqual({
      imported: 0,
      errors: [missingField],
    });
  });

  it('records one error and imports nothing when the league name is unset', async () => {
    const bootstrap = vi
      .fn<ExternalSystemBootstrapService['bootstrap']>()
      .mockResolvedValue({ ok: true, ids: [1, 2] });
    const upsert = vi.fn<LeaguesImportService['upsert']>();
    const { service, resultSpy } = await makeService({
      getLeagueName: () => {
        throw new Error('league.name is not set in import-tp-config.json5');
      },
      bootstrap,
      upsert,
    });

    await service.importLeague();

    const { errors } = resultArgs(resultSpy);
    expect(errors).toHaveLength(1);
    const error = defined(errors[0]);
    expect(error.message).toBe(
      'league.name is not set in import-tp-config.json5',
    );
    expect(error.item).toEqual({
      externalSystems: [TP_EXTERNAL_SYSTEM_NAME, 'Name'],
    });
    expect(upsert).not.toHaveBeenCalled();
  });

  it('stringifies a non-Error thrown while reading the league name', async () => {
    const bootstrap = vi
      .fn<ExternalSystemBootstrapService['bootstrap']>()
      .mockResolvedValue({ ok: true, ids: [1, 2] });
    const upsert = vi.fn<LeaguesImportService['upsert']>();
    const { service, resultSpy } = await makeService({
      getLeagueName: () => {
        // eslint-disable-next-line @typescript-eslint/only-throw-error
        throw 'league.name is not set';
      },
      bootstrap,
      upsert,
    });

    await service.importLeague();

    const { errors } = resultArgs(resultSpy);
    expect(errors).toHaveLength(1);
    expect(errors[0]?.message).toBe('league.name is not set');
    expect(upsert).not.toHaveBeenCalled();
  });

  it('records one error when the external system bootstrap fails', async () => {
    const bootstrap = vi
      .fn<ExternalSystemBootstrapService['bootstrap']>()
      .mockResolvedValue({
        ok: false,
        error: {
          item: { externalSystems: [TP_EXTERNAL_SYSTEM_NAME, 'Name'] },
          message: 'network timeout',
        },
      });
    const upsert = vi.fn<LeaguesImportService['upsert']>();
    const { service, resultSpy } = await makeService({
      getLeagueName: () => 'tLoEG',
      bootstrap,
      upsert,
    });

    await service.importLeague();

    const { errors } = resultArgs(resultSpy);
    expect(errors).toHaveLength(1);
    const error = defined(errors[0]);
    expect(error.message).toBe('network timeout');
    expect(error.item).toEqual({
      externalSystems: [TP_EXTERNAL_SYSTEM_NAME, 'Name'],
    });
    expect(upsert).not.toHaveBeenCalled();
  });

  it('returns the ImportResult built by ImportResultService unchanged', async () => {
    const bootstrap = vi
      .fn<ExternalSystemBootstrapService['bootstrap']>()
      .mockResolvedValue({ ok: true, ids: [1, 2] });
    const upsert = vi
      .fn<LeaguesImportService['upsert']>()
      .mockResolvedValue(leagueRecord(10, 'tLoEG'));
    const { service, resultSpy } = await makeService({
      getLeagueName: () => 'tLoEG',
      bootstrap,
      upsert,
    });

    const { result } = await service.importLeague();

    expect(result).toBe(defined(resultSpy.mock.results[0]).value);
  });
});
