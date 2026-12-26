import type { ImportError } from '@blood-bowl-tracker/import';
import {
  BBL_EXTERNAL_SYSTEM_NAME,
  ExternalSystemBootstrapService,
  ImportResultService,
  LeaguesImportService,
  NameExternalIdService,
} from '@blood-bowl-tracker/import';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import type { MockInstance } from 'vitest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mock, type MockProxy } from 'vitest-mock-extended';

import { BblLeaguesImportService } from './bbl-leagues-import.service';
import { LeagueConfigService } from './league-config.service';

type ResultSpy = MockInstance<ImportResultService['result']>;

/** The `{ imported, errors }` the service under test handed to ImportResultService.result. */
function resultArgs(resultSpy: ResultSpy): {
  imported: number;
  errors: ImportError[];
} {
  return defined(resultSpy.mock.calls[0]?.[0]);
}

interface Mocks {
  config: MockProxy<LeagueConfigService>;
  leaguesImport: MockProxy<LeaguesImportService>;
  bootstrap: MockProxy<ExternalSystemBootstrapService>;
  resultSpy: ResultSpy;
}

describe('BblLeaguesImportService', () => {
  let service: BblLeaguesImportService;
  let mocks: Mocks;

  /**
   * Builds the service under test through a TestingModule with every
   * collaborator mocked except the pure, constructor-free ImportResultService
   * and NameExternalIdService, which run for real.
   */
  beforeEach(async () => {
    const config = mock<LeagueConfigService>();

    const leaguesImport = mock<LeaguesImportService>();

    const bootstrap = mock<ExternalSystemBootstrapService>();
    bootstrap.bootstrap.mockResolvedValue({ ok: true, ids: [1, 2] });

    const moduleRef = await Test.createTestingModule({
      providers: [
        BblLeaguesImportService,
        { provide: LeagueConfigService, useValue: config },
        { provide: LeaguesImportService, useValue: leaguesImport },
        { provide: ExternalSystemBootstrapService, useValue: bootstrap },
        // Pure and constructor-free (CLAUDE.md carve-out).
        NameExternalIdService,
        ImportResultService,
      ],
    }).compile();

    service = moduleRef.get(BblLeaguesImportService);
    mocks = {
      config,
      leaguesImport,
      bootstrap,
      resultSpy: vi.spyOn(moduleRef.get(ImportResultService), 'result'),
    };
  });

  it('bootstraps the BBL and Name external systems once', async () => {
    mocks.config.getLeagueNames.mockReturnValue(['tLoEG']);
    mocks.leaguesImport.upsert.mockResolvedValue({
      id: 42,
      name: 'tLoEG',
      createdAt: new Date('2026-01-01'),
      created: true,
    });

    await service.importLeagues();

    expect(mocks.bootstrap.bootstrap).toHaveBeenCalledTimes(1);
    expect(mocks.bootstrap.bootstrap).toHaveBeenCalledWith([
      { name: BBL_EXTERNAL_SYSTEM_NAME, category: 'imported_data_source' },
      { name: 'Name', category: 'bookkeeping' },
    ]);
  });

  it('attaches the BBL id to every configured league, found by its Name id', async () => {
    mocks.config.getLeagueNames.mockReturnValue(['tLoEG', 'GBBL']);
    mocks.leaguesImport.upsert
      .mockResolvedValueOnce({
        id: 42,
        name: 'tLoEG',
        createdAt: new Date('2026-01-01'),
        created: true,
      })
      .mockResolvedValueOnce({
        id: 43,
        name: 'GBBL',
        createdAt: new Date('2026-01-01'),
        created: true,
      });

    await service.importLeagues();

    expect(resultArgs(mocks.resultSpy).imported).toBe(2);
    expect(mocks.leaguesImport.upsert).toHaveBeenNthCalledWith(
      1,
      {
        externalIds: [
          { externalSystemId: 2, externalId: 'tLoEG' },
          { externalSystemId: 1, externalId: 'tLoEG' },
        ],
      },
      expect.any(Array),
    );
    expect(mocks.leaguesImport.upsert).toHaveBeenNthCalledWith(
      2,
      {
        externalIds: [
          { externalSystemId: 2, externalId: 'GBBL' },
          { externalSystemId: 1, externalId: 'GBBL' },
        ],
      },
      expect.any(Array),
    );
  });

  it('keeps only the upsert error for a league missing from the catalog, and continues', async () => {
    mocks.config.getLeagueNames.mockReturnValue(['Unknown', 'GBBL']);
    const missingField = {
      item: { externalIds: [] },
      message: 'Failed to import league: name is required',
    };
    mocks.leaguesImport.upsert
      .mockImplementationOnce((_data, errors) => {
        errors.push(missingField);
        return Promise.resolve(undefined);
      })
      .mockResolvedValueOnce({
        id: 43,
        name: 'GBBL',
        createdAt: new Date('2026-01-01'),
        created: false,
      });

    await service.importLeagues();

    expect(mocks.leaguesImport.upsert).toHaveBeenCalledTimes(2);
    expect(resultArgs(mocks.resultSpy)).toEqual({
      imported: 1,
      errors: [missingField],
    });
  });

  it('records one error and imports nothing when leagues config is invalid', async () => {
    mocks.config.getLeagueNames.mockImplementation(() => {
      throw new Error('leagues is not set in import-bbl-config.json5');
    });

    await service.importLeagues();

    expect(resultArgs(mocks.resultSpy)).toEqual({
      imported: 0,
      errors: [
        {
          item: { externalSystems: [BBL_EXTERNAL_SYSTEM_NAME, 'Name'] },
          message: 'leagues is not set in import-bbl-config.json5',
        },
      ],
    });
    expect(mocks.leaguesImport.upsert).not.toHaveBeenCalled();
  });

  it('records one error and imports nothing when an external system upsert fails', async () => {
    mocks.config.getLeagueNames.mockReturnValue(['tLoEG']);
    mocks.bootstrap.bootstrap.mockResolvedValue({
      ok: false,
      error: {
        item: { externalSystems: [BBL_EXTERNAL_SYSTEM_NAME, 'Name'] },
        message: 'network timeout',
      },
    });

    await service.importLeagues();

    const { errors } = resultArgs(mocks.resultSpy);
    expect(errors).toHaveLength(1);
    expect(errors[0]?.message).toBe('network timeout');
    expect(errors[0]?.item).toEqual({
      externalSystems: [BBL_EXTERNAL_SYSTEM_NAME, 'Name'],
    });
    expect(mocks.leaguesImport.upsert).not.toHaveBeenCalled();
  });

  it('returns the ImportResult built by ImportResultService unchanged', async () => {
    mocks.config.getLeagueNames.mockReturnValue(['tLoEG']);
    mocks.leaguesImport.upsert.mockResolvedValue({
      id: 42,
      name: 'tLoEG',
      createdAt: new Date('2026-01-01'),
      created: true,
    });

    const { result } = await service.importLeagues();

    expect(result).toBe(defined(mocks.resultSpy.mock.results[0]).value);
  });
});
