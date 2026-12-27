import { describe, expect, it } from 'vitest';

import type { EraConfig } from '../eras/era-config.service';
import { mockBblSourceReaderByType } from '../shared/bbl-source-reader-mock.test-helpers';
import {
  goodPlayer,
  importOptions,
  makeService,
  plPage,
  resultArgs,
} from './bbl-players-import.test-helpers';

/** The default "LRB" era, auto-assigning the given pid range. goodPlayer's pid is 42. */
function lrbEra(range: {
  firstPlayerId: number;
  lastPlayerId?: number;
}): EraConfig {
  return {
    leagueName: 'tLoEG',
    location: 'leagues[0].eras[0]',
    identity: { name: 'LRB' },
    dates: { autoAssignByDate: true },
    players: { ...range, autoAssignByPlayerId: true },
  };
}

describe('BblPlayersImportService era pid range', () => {
  it("assigns a pid equal to the era's firstPlayerId", async () => {
    const { service, mocks } = await makeService(
      mockBblSourceReaderByType({ pl: [plPage(goodPlayer)] }),
      [lrbEra({ firstPlayerId: 42, lastPlayerId: 9999 })],
    );

    await service.importPlayers(importOptions);

    expect(resultArgs(mocks.resultSpy).imported).toBe(1);
    expect(mocks.playersImport.upsertPlayerResult).toHaveBeenCalled();
  });

  it("assigns a pid equal to the era's lastPlayerId", async () => {
    const { service, mocks } = await makeService(
      mockBblSourceReaderByType({ pl: [plPage(goodPlayer)] }),
      [lrbEra({ firstPlayerId: 1, lastPlayerId: 42 })],
    );

    await service.importPlayers(importOptions);

    expect(resultArgs(mocks.resultSpy).imported).toBe(1);
    expect(mocks.playersImport.upsertPlayerResult).toHaveBeenCalled();
  });

  // With no lastPlayerId the upper-bound check passes on its own, so only the
  // firstPlayerId comparison decides whether the pid belongs to the era.
  it('does not assign a pid below the firstPlayerId of an open-ended era', async () => {
    const { service, mocks } = await makeService(
      mockBblSourceReaderByType({ pl: [plPage(goodPlayer)] }),
      [lrbEra({ firstPlayerId: 43 })],
    );

    await service.importPlayers(importOptions);

    const { imported, errors } = resultArgs(mocks.resultSpy);
    expect(imported).toBe(0);
    expect(errors).toEqual([
      {
        item: { pid: '42', name: 'Griff Oberwald' },
        message:
          'Skipped player "Griff Oberwald" (42): no era range contains this player id',
      },
    ]);
    expect(mocks.playersImport.upsertPlayerResult).not.toHaveBeenCalled();
  });
});
