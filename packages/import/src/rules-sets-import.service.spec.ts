import type { ApiClient } from '@blood-bowl-tracker/api-client';
import { API_CLIENT } from '@blood-bowl-tracker/api-client';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { DeepMockProxy, MockProxy } from 'vitest-mock-extended';
import { mock, mockDeep } from 'vitest-mock-extended';

import { ImportRunnerService } from './import-runner.service';
import { RulesSetsImportService } from './rules-sets-import.service';

/**
 * The success/failure plumbing lives in `createUpsertImportServiceBase` and is
 * covered by `upsert-import-service-base.spec.ts`. What is entity-specific
 * here — and all this suite asserts — is which client resource the service
 * upserts through and how it words a failure.
 */
describe('RulesSetsImportService', () => {
  let service: RulesSetsImportService;
  let client: DeepMockProxy<ApiClient>;
  let runner: MockProxy<ImportRunnerService>;

  const data = {
    name: 'BB2020',
    externalIds: [{ externalSystemId: 1, externalId: 'BB2020' }],
  };

  beforeEach(async () => {
    client = mockDeep<ApiClient>();
    runner = mock<ImportRunnerService>();
    const moduleRef = await Test.createTestingModule({
      providers: [
        RulesSetsImportService,
        { provide: API_CLIENT, useValue: client },
        { provide: ImportRunnerService, useValue: runner },
      ],
    }).compile();
    service = moduleRef.get(RulesSetsImportService);
  });

  it('upserts through the rules sets resource', async () => {
    runner.recordUpsertResult.mockResolvedValue(undefined);

    await service.upsert(data, []);

    await defined(runner.recordUpsertResult.mock.calls[0])[0].upsert();
    expect(client.rulesSets.upsert).toHaveBeenCalledWith(data);
  });

  it('names the rules set in its error message', async () => {
    runner.recordUpsertResult.mockResolvedValue(undefined);

    await service.upsert(data, []);

    const options = defined(runner.recordUpsertResult.mock.calls[0])[0];
    expect(options.buildErrorMessage(new Error('conflict'))).toBe(
      'Failed to import rules set "BB2020": conflict',
    );
    expect(options.buildErrorMessage('boom')).toBe(
      'Failed to import rules set "BB2020": boom',
    );
  });

  it('names the rules set by its first external id when no name is sent', async () => {
    runner.recordUpsertResult.mockResolvedValue(undefined);

    await service.upsert(
      {
        externalIds: [
          { externalSystemId: 2, externalId: 'CRP' },
          { externalSystemId: 1, externalId: 'crp' },
        ],
      },
      [],
    );

    const options = defined(runner.recordUpsertResult.mock.calls[0])[0];
    expect(options.buildErrorMessage(new Error('name is required'))).toBe(
      'Failed to import rules set "CRP": name is required',
    );
  });
});
