import type { ApiClient } from '@blood-bowl-tracker/api-client';
import { API_CLIENT } from '@blood-bowl-tracker/api-client';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { DeepMockProxy, MockProxy } from 'vitest-mock-extended';
import { mock, mockDeep } from 'vitest-mock-extended';

import { ImportRunnerService } from './import-runner.service';
import { SkillsImportService } from './skills-import.service';

/**
 * The success/failure plumbing lives in `createUpsertImportServiceBase` and is
 * covered by `upsert-import-service-base.spec.ts`. What is entity-specific
 * here — and all this suite asserts — is which client resource the service
 * upserts through and how it words a failure.
 */
describe('SkillsImportService', () => {
  let service: SkillsImportService;
  let client: DeepMockProxy<ApiClient>;
  let runner: MockProxy<ImportRunnerService>;

  const data = {
    name: 'Dodge',
    externalIds: [{ externalSystemId: 1, externalId: 'Dodge' }],
  };

  beforeEach(async () => {
    client = mockDeep<ApiClient>();
    runner = mock<ImportRunnerService>();
    const moduleRef = await Test.createTestingModule({
      providers: [
        SkillsImportService,
        { provide: API_CLIENT, useValue: client },
        { provide: ImportRunnerService, useValue: runner },
      ],
    }).compile();
    service = moduleRef.get(SkillsImportService);
  });

  it('upserts through the skills resource', async () => {
    runner.recordUpsertResult.mockResolvedValue(undefined);

    await service.upsert(data, []);

    await defined(runner.recordUpsertResult.mock.calls[0])[0].upsert();
    expect(client.skills.upsert).toHaveBeenCalledWith(data);
  });

  it('names the skill in its error message', async () => {
    runner.recordUpsertResult.mockResolvedValue(undefined);

    await service.upsert(data, []);

    const options = defined(runner.recordUpsertResult.mock.calls[0])[0];
    expect(options.buildErrorMessage(new Error('conflict'))).toBe(
      'Failed to import skill "Dodge": conflict',
    );
    expect(options.buildErrorMessage('boom')).toBe(
      'Failed to import skill "Dodge": boom',
    );
  });

  it('names the skill by its first external id when no name is sent', async () => {
    runner.recordUpsertResult.mockResolvedValue(undefined);
    const { name: _name, ...unnamed } = data;

    await service.upsert(
      {
        ...unnamed,
        externalIds: [{ externalSystemId: 1, externalId: 'skill-7' }],
      },
      [],
    );

    const options = defined(runner.recordUpsertResult.mock.calls[0])[0];
    expect(options.buildErrorMessage(new Error('conflict'))).toBe(
      'Failed to import skill "skill-7": conflict',
    );
  });
});
