import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { ResolvedReferences } from './resolved-references';
import { ResolvedReferencesService } from './resolved-references.service';
import type { ImportError } from './types';

const transportError: ImportError = {
  item: { kind: 'race', refCount: 2 },
  message: 'Reference lookup for "race" failed: fetch failed',
  kind: 'transport',
};
const miss: ImportError = {
  item: { team: 'x' },
  message: 'could not resolve race',
};

describe('ResolvedReferencesService', () => {
  let service: ResolvedReferencesService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [ResolvedReferencesService],
    }).compile();
    service = moduleRef.get(ResolvedReferencesService);
  });

  describe('unresolvedError', () => {
    it('tags the error transport when the lookup failed in transport', () => {
      const map = new ResolvedReferences([], transportError);

      expect(service.unresolvedError(map, miss)).toEqual({
        ...miss,
        kind: 'transport',
      });
    });

    it('leaves a miss from a successful lookup untagged', () => {
      const map = new ResolvedReferences([['k', 1]]);

      expect(service.unresolvedError(map, miss)).toBe(miss);
    });
  });

  describe('recordTransportFailure', () => {
    it('appends the batch-level transport error', () => {
      const errors: ImportError[] = [];

      service.recordTransportFailure(
        new ResolvedReferences([], transportError),
        errors,
      );

      expect(errors).toEqual([transportError]);
    });

    it('appends nothing for a lookup that did not fail in transport', () => {
      const errors: ImportError[] = [];

      service.recordTransportFailure(new ResolvedReferences(), errors);

      expect(errors).toEqual([]);
    });
  });
});

describe('ResolvedReferences', () => {
  it('is a map of the given entries that did not fail in transport', () => {
    const map = new ResolvedReferences([['k', 7]]);

    expect(map.get('k')).toBe(7);
    expect(map.size).toBe(1);
    expect(map.failedTransport).toBe(false);
    expect(map.transportError).toBeUndefined();
  });

  it('reports a transport failure when it carries a transport error', () => {
    const map = new ResolvedReferences([], transportError);

    expect(map.size).toBe(0);
    expect(map.failedTransport).toBe(true);
    expect(map.transportError).toBe(transportError);
  });
});
