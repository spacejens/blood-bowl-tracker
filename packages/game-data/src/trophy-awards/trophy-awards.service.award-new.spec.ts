import { DB } from '@blood-bowl-tracker/db';
import type { QueryOutcome } from '@blood-bowl-tracker/db/test-helpers';
import { mockDb } from '@blood-bowl-tracker/db/test-helpers';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';
import { mock } from 'vitest-mock-extended';

import { UnspentSppDecisionService } from '../advancements/unspent-spp-decision.service';
import { PlayerSkillsService } from '../player-skills/player-skills.service';
import {
  TrophyAwardRecipientMismatchError,
  TrophyAwardsService,
} from './trophy-awards.service';
import { uniqueViolation } from './trophy-awards.test-helpers';

const award = { trophyId: 1, competitionId: 2, playerId: 4 };
const trophy = {
  recipientKind: 'player',
  competitionGroupId: 5,
  leagueId: null,
};
const recorded = { id: 11, ...award, teamEraId: 3 };

async function makeService(...txRows: QueryOutcome[]) {
  const own = mockDb();
  const tx = mockDb(...txRows);
  const moduleRef = await Test.createTestingModule({
    providers: [
      TrophyAwardsService,
      { provide: DB, useValue: own.db },
      {
        provide: UnspentSppDecisionService,
        useValue: mock<UnspentSppDecisionService>(),
      },
      { provide: PlayerSkillsService, useValue: mock<PlayerSkillsService>() },
    ],
  }).compile();
  return { own, tx, service: moduleRef.get(TrophyAwardsService) };
}

describe('TrophyAwardsService.awardNew', () => {
  it("records the award with the caller's transaction only", async () => {
    const { own, tx, service } = await makeService(
      [trophy],
      [{ competitionGroupId: 5 }],
      [{ teamEraId: 3 }],
      [recorded],
    );

    await expect(service.awardNew(tx.db, award)).resolves.toEqual(recorded);
    expect(tx.chains[3]?.values).toHaveBeenCalledWith({
      ...award,
      teamEraId: 3,
    });
    expect(own.chains).toHaveLength(0);
  });

  it('checks the trophy like any other award', async () => {
    const { tx, service } = await makeService([
      { ...trophy, recipientKind: 'team' },
    ]);

    await expect(service.awardNew(tx.db, award)).rejects.toThrow(
      TrophyAwardRecipientMismatchError,
    );
  });

  it('passes on a duplicate, so the caller rolls back', async () => {
    const violation = uniqueViolation();
    const { tx, service } = await makeService(
      [trophy],
      [{ competitionGroupId: 5 }],
      [{ teamEraId: 3 }],
      violation,
    );

    await expect(service.awardNew(tx.db, award)).rejects.toBe(violation);
  });

  it('refuses an insert that returned nothing', async () => {
    const { tx, service } = await makeService(
      [trophy],
      [{ competitionGroupId: 5 }],
      [{ teamEraId: 3 }],
      [],
    );

    await expect(service.awardNew(tx.db, award)).rejects.toThrow(
      'returned no row',
    );
  });
});
