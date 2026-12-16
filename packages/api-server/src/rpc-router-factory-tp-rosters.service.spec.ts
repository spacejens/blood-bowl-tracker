import { call } from '@orpc/server';
import { beforeEach, describe, expect, it } from 'vitest';

import { createRouterHarness } from './rpc-router-factory.test-helpers';

describe('RpcRouterFactoryService tpRosters router', () => {
  let harness: Awaited<ReturnType<typeof createRouterHarness>>;

  beforeEach(async () => {
    harness = await createRouterHarness();
  });

  it('imports one raw roster through TpRosterImportService', async () => {
    const outcome = {
      team: { success: true, imported: 1, errors: [] },
      players: { success: true, imported: 2, errors: [] },
      teamEras: [{ id: 31, eraId: 40 }],
      importedPlayers: [
        { lineUpId: 5001, playerId: 700, created: true, reportedSppTotal: 12 },
      ],
    };
    harness.mocks.tpRosterImportService.importRawRoster.mockResolvedValue(
      outcome,
    );
    const raw = { id: 163386 };

    const result = await call(harness.router.tpRosters.import, {
      roster: raw,
      era: 'Fourth era',
      externalSystemName: 'TP',
      deferSppTotal: true,
      legacyTpId: '220540',
      aliasTpIds: ['0f8e4a52-6d3b-4c1e-9a7f-2b5c8d9e1f30'],
      eraAliasTpIds: ['0f8e4a52-6d3b-4c1e-9a7f-2b5c8d9e1f30'],
    });

    expect(result).toEqual(outcome);
    expect(
      harness.mocks.tpRosterImportService.importRawRoster,
    ).toHaveBeenCalledWith({
      content: raw,
      era: 'Fourth era',
      externalSystemName: 'TP',
      matchEmbeddedPlayers: [],
      deferSppTotal: true,
      legacyTpId: '220540',
      aliasTpIds: ['0f8e4a52-6d3b-4c1e-9a7f-2b5c8d9e1f30'],
      eraAliasTpIds: ['0f8e4a52-6d3b-4c1e-9a7f-2b5c8d9e1f30'],
    });
  });
});
