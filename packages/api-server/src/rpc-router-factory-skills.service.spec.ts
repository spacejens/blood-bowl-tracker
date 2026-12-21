import { call } from '@orpc/server';
import { beforeEach, describe, expect, it } from 'vitest';

import { createRouterHarness } from './rpc-router-factory.test-helpers';

const skill = {
  id: 7,
  name: 'Block',
  createdAt: new Date('2026-01-01'),
};

// The db row carries history-tracking columns the contract's SkillSchema
// does not; the mock must supply them to satisfy SkillsService's return
// type, but the expectations below only assert on what the contract carries.
const skillRow = {
  ...skill,
  updatedAt: new Date('2026-01-01'),
  historyVersion: 1,
  historyPeriod: '["2026-01-01 00:00:00+00",)',
};

describe('RpcRouterFactoryService skills routers', () => {
  let harness: Awaited<ReturnType<typeof createRouterHarness>>;

  beforeEach(async () => {
    harness = await createRouterHarness();
  });

  it('flattens a created skill and its created flag into the upsert response', async () => {
    harness.mocks.skillsService.upsert.mockResolvedValue({
      skill: skillRow,
      created: true,
    });

    const result = await call(harness.router.skills.upsert, {
      name: 'Block',
      externalIds: [{ externalSystemId: 1, externalId: '3' }],
    });

    expect(result).toEqual({ ...skill, created: true });
  });

  it('answers a resolve with what the service found', async () => {
    harness.mocks.skillsService.resolve.mockResolvedValue({
      found: true,
      id: 7,
    });

    await expect(
      call(harness.router.skills.resolve, {
        externalSystemId: 1,
        externalId: '3',
      }),
    ).resolves.toEqual({ found: true, id: 7 });
  });
});
