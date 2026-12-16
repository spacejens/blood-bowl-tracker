import { call } from '@orpc/server';
import { beforeEach, describe, expect, it } from 'vitest';

import { createRouterHarness } from './rpc-router-factory.test-helpers';

describe('RpcRouterFactoryService players.lookupBatch', () => {
  let harness: Awaited<ReturnType<typeof createRouterHarness>>;

  beforeEach(async () => {
    harness = await createRouterHarness();
  });

  it('routes straight to PlayersService.lookupBatch', async () => {
    const refs = [
      { externalSystemId: 1, externalId: '4482' },
      { externalSystemId: 1, externalId: 'ghost' },
    ];
    harness.mocks.playersService.lookupBatch.mockResolvedValue([
      { found: true, id: 7, teamEraId: 40, eraId: 3 },
      { found: false },
    ]);

    const result = await call(harness.router.players.lookupBatch, refs);

    expect(harness.mocks.playersService.lookupBatch).toHaveBeenCalledWith(refs);
    expect(result).toEqual([
      { found: true, id: 7, teamEraId: 40, eraId: 3 },
      { found: false },
    ]);
  });

  it('rejects an empty request before reaching the service', async () => {
    await expect(
      call(harness.router.players.lookupBatch, []),
    ).rejects.toThrow();
    expect(harness.mocks.playersService.lookupBatch).not.toHaveBeenCalled();
  });
});
