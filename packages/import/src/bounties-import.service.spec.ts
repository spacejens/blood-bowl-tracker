import type { ApiClient } from '@blood-bowl-tracker/api-client';
import { API_CLIENT } from '@blood-bowl-tracker/api-client';
import type { UpsertBounty } from '@blood-bowl-tracker/api-contract';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { DeepMockProxy, MockProxy } from 'vitest-mock-extended';
import { mock, mockDeep } from 'vitest-mock-extended';

import type { BatchBuffer } from './batch-buffer.service';
import { BatchBufferService } from './batch-buffer.service';
import { BountiesImportService } from './bounties-import.service';
import type { ImportError } from './types';

describe('BountiesImportService', () => {
  let service: BountiesImportService;
  let client: DeepMockProxy<ApiClient>;
  let batchBuffer: MockProxy<BatchBufferService>;

  const data: UpsertBounty = {
    playerId: 9,
    payingTeamEraId: 500,
    amount: 70000,
    reason: 'Olaf need a good stomping!',
    outcome: 'active',
    externalIds: [{ externalSystemId: 1, externalId: '4482-dri-1' }],
  };

  beforeEach(async () => {
    client = mockDeep<ApiClient>();
    batchBuffer = mock<BatchBufferService>();
    const moduleRef = await Test.createTestingModule({
      providers: [
        BountiesImportService,
        { provide: API_CLIENT, useValue: client },
        { provide: BatchBufferService, useValue: batchBuffer },
      ],
    }).compile();
    service = moduleRef.get(BountiesImportService);
  });

  it('createBatch builds a buffer whose upsertBatch calls the bounties client', async () => {
    const errors: ImportError[] = [];
    const buffer = {} as BatchBuffer<unknown>;
    batchBuffer.create.mockReturnValue(buffer);
    client.bounties.upsertBatch.mockResolvedValue([]);

    expect(service.createBatch(errors)).toBe(buffer);

    const options = defined(batchBuffer.create.mock.calls[0])[0];
    expect(options.errors).toBe(errors);
    await options.upsertBatch([data]);
    expect(client.bounties.upsertBatch).toHaveBeenCalledWith([data]);
  });

  it('createBatch names the bounty by its external id in a failure message', () => {
    batchBuffer.create.mockReturnValue({} as BatchBuffer<unknown>);

    service.createBatch([]);

    const options = defined(batchBuffer.create.mock.calls[0])[0];
    expect(options.buildErrorMessage(data, 'conflict')).toBe(
      'Failed to import bounty "4482-dri-1": conflict',
    );
  });

  it('createBatch still builds a failure message for a bounty with no external id', () => {
    batchBuffer.create.mockReturnValue({} as BatchBuffer<unknown>);

    service.createBatch([]);

    const options = defined(batchBuffer.create.mock.calls[0])[0];
    expect(options.buildErrorMessage({ ...data, externalIds: [] }, 'x')).toBe(
      'Failed to import bounty "undefined": x',
    );
  });

  it('addToBatch delegates to the buffer service and returns its count', async () => {
    const buffer = {} as BatchBuffer<UpsertBounty>;
    batchBuffer.add.mockResolvedValue(3);

    await expect(service.addToBatch(buffer, data)).resolves.toBe(3);
    expect(batchBuffer.add).toHaveBeenCalledWith(buffer, data);
  });

  it('flushBatch delegates to the buffer service and returns its count', async () => {
    const buffer = {} as BatchBuffer<UpsertBounty>;
    batchBuffer.flush.mockResolvedValue(7);

    await expect(service.flushBatch(buffer)).resolves.toBe(7);
    expect(batchBuffer.flush).toHaveBeenCalledWith(buffer);
  });
});
