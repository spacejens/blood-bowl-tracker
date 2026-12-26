import type { Db } from '@blood-bowl-tracker/db';
import {
  competitionGroups,
  competitions,
  eras,
  leagues,
  matches,
} from '@blood-bowl-tracker/db';
import {
  closeTestDb,
  resetGameDataTables,
} from '@blood-bowl-tracker/db/test-helpers';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { connectTestDb, insertOne } from './e2e-database';

/**
 * `matches_scheduled_only_when_unplayed` is a single-table CHECK constraint
 * (see `matches.ts` in packages/db), so it is exercised against real
 * Postgres, as `trophies-award-rule-constraint.e2e-spec.ts` does.
 */
describe('matches_scheduled_only_when_unplayed check constraint (real Postgres)', () => {
  let db: Db;
  let competitionId: number;

  beforeAll(async () => {
    db = await connectTestDb();
  });

  afterAll(async () => {
    await closeTestDb(db);
  });

  beforeEach(async () => {
    await resetGameDataTables(db);
    const league = await insertOne(
      db.insert(leagues).values({ name: 'Schedule League' }).returning(),
    );
    const era = await insertOne(
      db
        .insert(eras)
        .values({
          name: 'Schedule Era',
          leagueId: league.id,
          startDate: '2020-01-01',
        })
        .returning(),
    );
    const group = await insertOne(
      db
        .insert(competitionGroups)
        .values({
          name: 'Schedule Season',
          leagueId: league.id,
          namePattern: '^Schedule Season$',
        })
        .returning(),
    );
    const competition = await insertOne(
      db
        .insert(competitions)
        .values({
          name: 'Schedule Season',
          type: 'season',
          eraId: era.id,
          competitionGroupId: group.id,
        })
        .returning(),
    );
    competitionId = competition.id;
  });

  const base = () => ({
    competitionId,
    name: 'Round 1',
    category: 'normal' as const,
  });

  it('accepts a match with neither a played nor a scheduled time', async () => {
    await expect(db.insert(matches).values(base())).resolves.not.toThrow();
  });

  it('accepts an upcoming match with a scheduled time', async () => {
    await expect(
      db
        .insert(matches)
        .values({ ...base(), scheduledAt: new Date('2027-01-05T19:00:00Z') }),
    ).resolves.not.toThrow();
  });

  it('accepts a played match without a scheduled time', async () => {
    await expect(
      db
        .insert(matches)
        .values({ ...base(), playedAt: new Date('2026-12-01T19:00:00Z') }),
    ).resolves.not.toThrow();
  });

  it('rejects a played match that keeps a scheduled time', async () => {
    await expect(
      db.insert(matches).values({
        ...base(),
        playedAt: new Date('2026-12-01T19:00:00Z'),
        scheduledAt: new Date('2026-12-01T18:00:00Z'),
      }),
    ).rejects.toMatchObject({
      cause: { constraint_name: 'matches_scheduled_only_when_unplayed' },
    });
  });
});
