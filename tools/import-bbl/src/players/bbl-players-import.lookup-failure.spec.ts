import { describe, expect, it } from 'vitest';

import { mockBblSourceReaderByType } from '../shared/bbl-source-reader-mock.test-helpers';
import {
  LOOKUP_TRANSPORT_ERROR,
  mockTransportFailedLookup,
} from '../shared/reference-lookup-mock.test-helpers';
import {
  goodPlayer,
  importOptions,
  makeService,
  plPage,
  resultArgs,
} from './bbl-players-import.test-helpers';

describe('BblPlayersImportService reference lookup failures', () => {
  it('records the era lookup transport failure and tags the "not imported" era skip transport', async () => {
    const { service, mocks } = await makeService(
      mockBblSourceReaderByType({ pl: [plPage(goodPlayer)] }),
    );
    mockTransportFailedLookup(mocks.lookup, ['era']);

    await service.importPlayers(importOptions);

    const { imported, errors } = resultArgs(mocks.importResults);
    expect(imported).toBe(0);
    expect(errors).toEqual([
      LOOKUP_TRANSPORT_ERROR,
      expect.objectContaining({
        message: expect.stringContaining('not imported') as string,
        kind: 'transport',
      }),
    ]);
  });

  it('records the position lookup transport failure and tags the position miss transport', async () => {
    const { service, mocks } = await makeService(
      mockBblSourceReaderByType({ pl: [plPage(goodPlayer)] }),
    );
    mockTransportFailedLookup(mocks.lookup, ['position']);

    await service.importPlayers(importOptions);

    const { errors } = resultArgs(mocks.importResults);
    expect(errors).toEqual([
      LOOKUP_TRANSPORT_ERROR,
      {
        item: { pid: '42', typId: goodPlayer.typId, raceBblId: '7' },
        message: `Skipped player "Griff Oberwald" (42): no position for ${goodPlayer.typId}-7`,
        kind: 'transport',
      },
    ]);
  });

  it('keeps a skipped player whose team race has no BBL id a data error while the position lookup failed', async () => {
    const { service, mocks } = await makeService(
      mockBblSourceReaderByType({ pl: [plPage(goodPlayer)] }),
    );
    mockTransportFailedLookup(mocks.lookup, ['position']);

    await service.importPlayers({
      ...importOptions,
      racesByBblId: new Map(),
    });

    const { errors } = resultArgs(mocks.importResults);
    expect(errors[0]).toEqual(LOOKUP_TRANSPORT_ERROR);
    const miss = errors.find((e) => e.message.includes('Skipped player'));
    expect(miss).toBeDefined();
    expect(miss?.kind).toBeUndefined();
  });
});
