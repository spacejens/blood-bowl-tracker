import { ApiUnreachableError } from '@blood-bowl-tracker/api-contract';
import {
  ImportResultService,
  UpsertRecorderService,
} from '@blood-bowl-tracker/import-shared';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { ExternalIdResolverService } from './external-id-resolver.service';
import { ReferenceLookupService } from './reference-lookup.service';
import { ResolvedReferences } from './resolved-references';

const ref = { externalSystemId: 1, externalId: 'id:47' };
const other = { externalSystemId: 1, externalId: 'id:48' };

describe('ReferenceLookupService', () => {
  const unreachable = new ApiUnreachableError({
    consecutiveFailures: 3,
    cause: new TypeError('fetch failed'),
  });

  let service: ReferenceLookupService;
  let resolver: MockProxy<ExternalIdResolverService>;
  let importResults: MockProxy<ImportResultService>;

  beforeEach(async () => {
    resolver = mock<ExternalIdResolverService>();
    importResults = mock<ImportResultService>();
    importResults.error.mockImplementation((args) => ({
      item: args.item,
      message: args.message,
    }));
    const moduleRef = await Test.createTestingModule({
      providers: [
        ReferenceLookupService,
        UpsertRecorderService,
        { provide: ExternalIdResolverService, useValue: resolver },
        { provide: ImportResultService, useValue: importResults },
      ],
    }).compile();
    service = moduleRef.get(ReferenceLookupService);
  });

  it('builds a lookup map of only the refs that resolved', async () => {
    resolver.resolveBatch.mockResolvedValue([9, undefined]);

    const map = await service.lookupMap('race', [ref, other]);

    expect(map.get(service.keyOf(ref))).toBe(9);
    expect(map.has(service.keyOf(other))).toBe(false);
  });

  it('de-duplicates repeated refs before asking the resolver', async () => {
    resolver.resolveBatch.mockResolvedValue([9]);

    const map = await service.lookupMap('race', [ref, ref]);

    expect(resolver.resolveBatch).toHaveBeenCalledWith('race', [ref]);
    expect(map.get(service.keyOf(ref))).toBe(9);
  });

  it('returns an empty lookup for no refs without asking the resolver', async () => {
    await expect(service.lookupMap('race', [])).resolves.toEqual(
      new ResolvedReferences(),
    );
    expect(resolver.resolveBatch).not.toHaveBeenCalled();
  });

  it('answers a lookup that did not fail in transport when the call succeeds', async () => {
    resolver.resolveBatch.mockResolvedValue([9, undefined]);

    const map = await service.lookupMap('race', [ref, other]);

    expect(map).toBeInstanceOf(ResolvedReferences);
    expect(map.failedTransport).toBe(false);
  });

  it('answers an empty lookup carrying a transport error when the call fails in transport', async () => {
    resolver.resolveBatch.mockRejectedValue(new TypeError('fetch failed'));

    const map = await service.lookupMap('race', [ref, other]);

    expect(map.size).toBe(0);
    expect(map.failedTransport).toBe(true);
    expect(map.transportError).toEqual({
      item: { kind: 'race', refCount: 2 },
      message:
        'Reference lookup for "race" failed for a batch of 2 reference(s): ' +
        'fetch failed. Every reference in this batch will be reported as ' +
        'unresolved.',
      kind: 'transport',
    });
  });

  it('answers a plain empty lookup and logs when the call fails otherwise', async () => {
    resolver.resolveBatch.mockRejectedValue(new Error('HTTP 500'));
    const consoleError = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);

    const map = await service.lookupMap('race', [ref, other]);

    expect(map.size).toBe(0);
    expect(map.failedTransport).toBe(false);
    expect(consoleError).toHaveBeenCalledWith(
      expect.stringContaining('HTTP 500'),
    );

    consoleError.mockRestore();
  });

  it('rethrows an unreachable API instead of answering an empty lookup', async () => {
    resolver.resolveBatch.mockRejectedValue(unreachable);

    await expect(
      service.lookupMap('race', [{ externalSystemId: 1, externalId: 'r1' }]),
    ).rejects.toBe(unreachable);
  });
});
