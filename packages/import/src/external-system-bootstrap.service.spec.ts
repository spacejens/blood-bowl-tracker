import { ApiUnreachableError } from '@blood-bowl-tracker/api-contract';
import {
  ImportResultService,
  UpsertRecorderService,
} from '@blood-bowl-tracker/import-shared';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { ExternalSystemBootstrapService } from './external-system-bootstrap.service';
import { ExternalSystemsImportService } from './external-systems-import.service';

describe('ExternalSystemBootstrapService', () => {
  const unreachable = new ApiUnreachableError({
    consecutiveFailures: 3,
    cause: new TypeError('fetch failed'),
  });

  let service: ExternalSystemBootstrapService;
  let externalSystemsImport: MockProxy<ExternalSystemsImportService>;
  let importResults: MockProxy<ImportResultService>;
  let recorder: MockProxy<UpsertRecorderService>;

  beforeEach(async () => {
    externalSystemsImport = mock<ExternalSystemsImportService>();
    importResults = mock<ImportResultService>();
    recorder = mock<UpsertRecorderService>();
    // Identity field copy (`{ item, message }` in, the same out): no branching,
    // no formatting, nothing that can drift out of sync with the real
    // ImportResultService — exempt from the canned-response rule.
    importResults.error.mockImplementation((args) => args);
    const moduleRef = await Test.createTestingModule({
      providers: [
        ExternalSystemBootstrapService,
        {
          provide: ExternalSystemsImportService,
          useValue: externalSystemsImport,
        },
        { provide: ImportResultService, useValue: importResults },
        { provide: UpsertRecorderService, useValue: recorder },
      ],
    }).compile();
    service = moduleRef.get(ExternalSystemBootstrapService);
  });

  it('upserts every entry and returns ok with the ids in the same order', async () => {
    externalSystemsImport.upsertExternalSystem
      .mockResolvedValueOnce(1)
      .mockResolvedValueOnce(2);

    await expect(
      service.bootstrap([
        { name: 'BBL', category: 'imported_data_source' },
        { name: 'Name', category: 'bookkeeping' },
      ]),
    ).resolves.toEqual({ ok: true, ids: [1, 2] });
    expect(externalSystemsImport.upsertExternalSystem).toHaveBeenNthCalledWith(
      1,
      'BBL',
      'imported_data_source',
    );
    expect(externalSystemsImport.upsertExternalSystem).toHaveBeenNthCalledWith(
      2,
      'Name',
      'bookkeeping',
    );
  });

  it('returns a not-ok result recording the names and message on failure', async () => {
    externalSystemsImport.upsertExternalSystem.mockRejectedValue(
      new Error('api down'),
    );

    await expect(
      service.bootstrap([
        { name: 'BBL', category: 'imported_data_source' },
        { name: 'Name', category: 'bookkeeping' },
      ]),
    ).resolves.toEqual({
      ok: false,
      error: {
        item: { externalSystems: ['BBL', 'Name'] },
        message: 'api down',
      },
    });
  });

  it('applies a caller-supplied prefix to the failure message', async () => {
    externalSystemsImport.upsertExternalSystem.mockRejectedValue(
      new Error('api down'),
    );

    await expect(
      service.bootstrap(
        [{ name: 'BBL', category: 'imported_data_source' }],
        'Failed to upsert external system: ',
      ),
    ).resolves.toEqual({
      ok: false,
      error: {
        item: { externalSystems: ['BBL'] },
        message: 'Failed to upsert external system: api down',
      },
    });
  });

  it('stringifies a non-Error throw', async () => {
    externalSystemsImport.upsertExternalSystem.mockRejectedValue('weird');

    await expect(
      service.bootstrap([{ name: 'BBL', category: 'imported_data_source' }]),
    ).resolves.toEqual({
      ok: false,
      error: { item: { externalSystems: ['BBL'] }, message: 'weird' },
    });
  });

  it('rethrows an unreachable API instead of returning a not-ok result', async () => {
    const wrapped = new Error('Failed to upsert external system "BBL"', {
      cause: unreachable,
    });
    externalSystemsImport.upsertExternalSystem.mockRejectedValue(wrapped);
    recorder.rethrowIfApiUnreachable.mockImplementation(() => {
      throw unreachable;
    });

    await expect(
      service.bootstrap([{ name: 'BBL', category: 'imported_data_source' }]),
    ).rejects.toBe(unreachable);
    expect(recorder.rethrowIfApiUnreachable).toHaveBeenCalledWith(wrapped);
  });
});
