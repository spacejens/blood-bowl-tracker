import type { Db } from '@blood-bowl-tracker/db';
import { leagues, trophies } from '@blood-bowl-tracker/db';
import {
  closeTestDb,
  resetGameDataTables,
} from '@blood-bowl-tracker/db/test-helpers';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { connectTestDb, insertOne } from './e2e-database';

/**
 * `trophies_award_rule` and `trophies_nominates_season_leaders` are plain
 * single-table CHECK constraints (see `trophies.ts` in packages/db), so they can only be exercised against real
 * Postgres, not a mocked db — mirrors the pattern in
 * `career-threshold-trophy-rule.e2e-spec.ts`.
 */
describe('trophies award rule check constraints (real Postgres)', () => {
  let db: Db;
  let leagueId: number;

  beforeAll(async () => {
    db = await connectTestDb();
  });

  afterAll(async () => {
    await closeTestDb(db);
  });

  beforeEach(async () => {
    await resetGameDataTables(db);
    const league = await insertOne(
      db.insert(leagues).values({ name: 'Constraint League' }).returning(),
    );
    leagueId = league.id;
  });

  it('rejects a computed max_count rule with a team recipient', async () => {
    await expect(
      db.insert(trophies).values({
        name: 'Invalid Trophy',
        recipientKind: 'team',
        sortOrder: 1000,
        leagueId,
        awardRuleKind: 'max_count',
        // A computed award rule kind carries no award procedure, so it is
        // stated as null — the real upsert path states it the same way.
        awardProcedure: null,
        awardRuleRole: 'acting',
        awardRuleTieCutoff: 1,
      }),
    ).rejects.toMatchObject({
      cause: { constraint_name: 'trophies_award_rule' },
    });
  });

  it('accepts a computed max_count rule with a player recipient', async () => {
    await expect(
      db.insert(trophies).values({
        name: 'Valid Trophy',
        recipientKind: 'player',
        sortOrder: 2000,
        leagueId,
        awardRuleKind: 'max_count',
        awardProcedure: null,
        awardRuleRole: 'acting',
        awardRuleTieCutoff: 1,
      }),
    ).resolves.not.toThrow();
  });

  it('rejects a trophy without a computed maximum that nominates season leaders', async () => {
    await expect(
      db.insert(trophies).values({
        name: 'Voted Trophy',
        recipientKind: 'player',
        sortOrder: 2000,
        leagueId,
        awardRuleKind: 'manual',
        awardProcedure: 'Voted.',
        nominatesSeasonLeaders: true,
      }),
    ).rejects.toMatchObject({
      cause: { constraint_name: 'trophies_nominates_season_leaders' },
    });
  });

  it.each(['max_count', 'max_spp_sum'] as const)(
    'accepts a %s trophy that nominates season leaders',
    async (awardRuleKind) => {
      await expect(
        db.insert(trophies).values({
          name: 'Leader Trophy',
          recipientKind: 'player',
          sortOrder: 2000,
          leagueId,
          awardRuleKind,
          awardProcedure: null,
          awardRuleRole: 'acting',
          awardRuleTieCutoff: 4,
          nominatesSeasonLeaders: true,
        }),
      ).resolves.not.toThrow();
    },
  );
});
