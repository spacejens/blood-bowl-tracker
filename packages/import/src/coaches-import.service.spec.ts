import type { ApiClient } from '@blood-bowl-tracker/api-client';
import { API_CLIENT } from '@blood-bowl-tracker/api-client';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { DeepMockProxy, MockProxy } from 'vitest-mock-extended';
import { mock, mockDeep } from 'vitest-mock-extended';

import { CoachesImportService } from './coaches-import.service';
import { ImportRunnerService } from './import-runner.service';

/**
 * The success/failure plumbing lives in `createUpsertImportServiceBase` and is
 * covered by `upsert-import-service-base.spec.ts`. What is entity-specific
 * here — and all this suite asserts — is which client resource the service
 * upserts through and how it words a failure.
 */
describe('CoachesImportService', () => {
  let service: CoachesImportService;
  let client: DeepMockProxy<ApiClient>;
  let runner: MockProxy<ImportRunnerService>;

  const data = {
    name: 'Roze Madder',
    externalIds: [{ externalSystemId: 1, externalId: 'id:1' }],
  };

  beforeEach(async () => {
    client = mockDeep<ApiClient>();
    runner = mock<ImportRunnerService>();
    const moduleRef = await Test.createTestingModule({
      providers: [
        CoachesImportService,
        { provide: API_CLIENT, useValue: client },
        { provide: ImportRunnerService, useValue: runner },
      ],
    }).compile();
    service = moduleRef.get(CoachesImportService);
  });

  it('upserts through the coaches resource', async () => {
    runner.recordUpsertResult.mockResolvedValue(undefined);

    await service.upsert(data, []);

    await defined(runner.recordUpsertResult.mock.calls[0])[0].upsert();
    expect(client.coaches.upsert).toHaveBeenCalledWith(data);
  });

  it('names the coach in its error message', async () => {
    runner.recordUpsertResult.mockResolvedValue(undefined);

    await service.upsert(data, []);

    const options = defined(runner.recordUpsertResult.mock.calls[0])[0];
    expect(options.buildErrorMessage(new Error('conflict'))).toBe(
      'Failed to import coach "Roze Madder": conflict',
    );
    expect(options.buildErrorMessage('boom')).toBe(
      'Failed to import coach "Roze Madder": boom',
    );
  });

  it('names the coach by its first external id when no name is sent', async () => {
    runner.recordUpsertResult.mockResolvedValue(undefined);
    const { name: _name, ...unnamed } = data;

    await service.upsert(unnamed, []);

    const options = defined(runner.recordUpsertResult.mock.calls[0])[0];
    expect(options.buildErrorMessage(new Error('conflict'))).toBe(
      'Failed to import coach "id:1": conflict',
    );
  });
});
