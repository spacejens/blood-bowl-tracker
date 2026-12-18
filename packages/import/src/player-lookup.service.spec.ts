import type { ApiClient } from '@blood-bowl-tracker/api-client';
import { API_CLIENT } from '@blood-bowl-tracker/api-client';
import { ApiUnreachableError } from '@blood-bowl-tracker/api-contract';
import {
  ImportResultService,
  UpsertRecorderService,
} from '@blood-bowl-tracker/import-shared';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { DeepMockProxy, MockProxy } from 'vitest-mock-extended';
import { mock, mockDeep } from 'vitest-mock-extended';

import { DEFAULT_BATCH_CHUNK_SIZE } from './batch-buffer.service';
import { PlayerLookupService } from './player-lookup.service';
import type { ImportError } from './types';

const ref = (externalId: string) => ({ externalSystemId: 1, externalId });

describe('PlayerLookupService', () => {
  const unreachable = new ApiUnreachableError({
    consecutiveFailures: 3,
    cause: new TypeError('fetch failed'),
  });

  let service: PlayerLookupService;
  let client: DeepMockProxy<ApiClient>;
  let recorder: MockProxy<UpsertRecorderService>;

  beforeEach(async () => {
    client = mockDeep<ApiClient>();
    recorder = mock<UpsertRecorderService>();
    recorder.isTransportFailure.mockReturnValue(false);
    const moduleRef = await Test.createTestingModule({
      providers: [
        PlayerLookupService,
        // Constructor-free and pure; its own docs allow a real provider.
        ImportResultService,
        { provide: API_CLIENT, useValue: client },
        { provide: UpsertRecorderService, useValue: recorder },
      ],
    }).compile();
    service = moduleRef.get(PlayerLookupService);
  });

  it('answers found refs with id, team era and era, and misses with undefined', async () => {
    client.players.lookupBatch.mockResolvedValue([
      { found: true, id: 7, teamEraId: 40, eraId: 3 },
      { found: false },
    ]);
    const errors: ImportError[] = [];

    await expect(
      service.lookupMany([ref('4482'), ref('ghost')], errors),
    ).resolves.toEqual([{ id: 7, teamEraId: 40, eraId: 3 }, undefined]);
    expect(client.players.lookupBatch).toHaveBeenCalledWith([
      ref('4482'),
      ref('ghost'),
    ]);
    expect(errors).toEqual([]);
  });

  it('makes no call for an empty request', async () => {
    await expect(service.lookupMany([], [])).resolves.toEqual([]);
    expect(client.players.lookupBatch).not.toHaveBeenCalled();
  });

  it('sends refs in chunks and keeps the answers aligned', async () => {
    const refs = Array.from({ length: DEFAULT_BATCH_CHUNK_SIZE + 1 }, (_, i) =>
      ref(String(i)),
    );
    client.players.lookupBatch
      .mockResolvedValueOnce(
        Array.from({ length: DEFAULT_BATCH_CHUNK_SIZE }, () => ({
          found: false as const,
        })),
      )
      .mockResolvedValueOnce([{ found: true, id: 9, teamEraId: 1, eraId: 2 }]);

    const answers = await service.lookupMany(refs, []);

    expect(client.players.lookupBatch).toHaveBeenCalledTimes(2);
    expect(client.players.lookupBatch.mock.calls[0][0]).toHaveLength(
      DEFAULT_BATCH_CHUNK_SIZE,
    );
    expect(client.players.lookupBatch.mock.calls[1][0]).toEqual([
      ref(String(DEFAULT_BATCH_CHUNK_SIZE)),
    ]);
    expect(answers).toHaveLength(DEFAULT_BATCH_CHUNK_SIZE + 1);
    expect(answers[DEFAULT_BATCH_CHUNK_SIZE]).toEqual({
      id: 9,
      teamEraId: 1,
      eraId: 2,
    });
  });

  it('reports one data error for a failed chunk and answers it as not found', async () => {
    client.players.lookupBatch.mockRejectedValue(new Error('boom'));
    recorder.messageOf.mockReturnValue('boom');
    const errors: ImportError[] = [];

    await expect(
      service.lookupMany([ref('1'), ref('2')], errors),
    ).resolves.toEqual([undefined, undefined]);
    expect(errors).toEqual([
      {
        item: { kind: 'player', refCount: 2 },
        message:
          'Player lookup failed for a batch of 2 reference(s): boom. ' +
          'Every player in this batch is treated as not found.',
      },
    ]);
  });

  it('reports a data error when the reply is shorter than the chunk and answers the missing tail as not found', async () => {
    client.players.lookupBatch.mockResolvedValue([
      { found: true, id: 7, teamEraId: 40, eraId: 3 },
    ]);
    const errors: ImportError[] = [];

    await expect(
      service.lookupMany([ref('1'), ref('2')], errors),
    ).resolves.toEqual([{ id: 7, teamEraId: 40, eraId: 3 }, undefined]);
    expect(errors).toEqual([
      {
        item: { kind: 'player', refCount: 2 },
        message:
          'Player lookup answered 1 result(s) for a batch of 2 ' +
          'reference(s). Players without an answer are treated as not found.',
      },
    ]);
  });

  it('tags a transport failure as transport', async () => {
    const thrown = new Error('fetch failed');
    client.players.lookupBatch.mockRejectedValue(thrown);
    recorder.isTransportFailure.mockReturnValue(true);
    recorder.messageOf.mockReturnValue('fetch failed');
    const errors: ImportError[] = [];

    await service.lookupMany([ref('1')], errors);

    expect(recorder.isTransportFailure).toHaveBeenCalledWith(thrown);
    expect(errors).toHaveLength(1);
    expect(errors[0].kind).toBe('transport');
  });

  it('still sends later chunks after one fails', async () => {
    const refs = Array.from({ length: DEFAULT_BATCH_CHUNK_SIZE + 1 }, (_, i) =>
      ref(String(i)),
    );
    client.players.lookupBatch
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValueOnce([{ found: true, id: 9, teamEraId: 1, eraId: 2 }]);
    recorder.messageOf.mockReturnValue('boom');
    const errors: ImportError[] = [];

    const answers = await service.lookupMany(refs, errors);

    expect(errors).toHaveLength(1);
    expect(answers[0]).toBeUndefined();
    expect(answers[DEFAULT_BATCH_CHUNK_SIZE]).toEqual({
      id: 9,
      teamEraId: 1,
      eraId: 2,
    });
  });

  it('rethrows an unreachable API instead of answering the chunk as not found', async () => {
    recorder.rethrowIfApiUnreachable.mockImplementation(() => {
      throw unreachable;
    });
    client.players.lookupBatch.mockRejectedValue(unreachable);
    const errors: ImportError[] = [];

    await expect(
      service.lookupMany([{ externalSystemId: 1, externalId: 'p1' }], errors),
    ).rejects.toBe(unreachable);
    expect(errors).toEqual([]);
  });
});
