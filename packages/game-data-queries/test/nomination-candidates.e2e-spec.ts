import 'reflect-metadata';

import type { Db } from '@blood-bowl-tracker/db';
import {
  competitionGroups,
  competitionNominations,
  competitions,
  trophies,
} from '@blood-bowl-tracker/db';
import {
  closeTestDb,
  resetGameDataTables,
} from '@blood-bowl-tracker/db/test-helpers';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { CompetitionsQueriesModule } from '../src/competitions/competitions-queries.module';
import { CompetitionsQueriesService } from '../src/competitions/competitions-queries.service';
import { makeDbModule } from './db-module';
import { connectTestDb, insertOne } from './e2e-database';
import type { LeagueFixture } from './match-fixtures';
import { seedLeague } from './match-fixtures';

/**
 * A league with two competition groups. `seedLeague` gives the first group
 * with "Season A 1" (February 2020); the second group gets "Season B 1".
 */
async function seed(db: Db): Promise<LeagueFixture & { groupId: number }> {
  const league = await seedLeague(db, 'A');
  const [first] = await db.select().from(competitionGroups);
  const other = await insertOne(
    db
      .insert(competitionGroups)
      .values({
        name: 'Season B',
        leagueId: league.leagueId,
        namePattern: '^Season B\\s*\\d+$',
      })
      .returning(),
  );
  await db.insert(competitions).values({
    name: 'Season B 1',
    type: 'season',
    eraId: league.eraId,
    competitionGroupId: other.id,
    startDate: '2020-03-01',
  });
  return { ...league, groupId: defined(first).id };
}

async function addTrophy(
  db: Db,
  scope: { competitionGroupId: number } | { leagueId: number },
  acceptsNominations = true,
): Promise<void> {
  await db.insert(trophies).values({
    name: 'Season MVP',
    recipientKind: 'player',
    awardRuleKind: 'manual',
    awardProcedure: 'Voted for by the coaches.',
    acceptsNominations,
    sortOrder: 1,
    ...scope,
  });
}

describe('CompetitionsQueriesService.searchUnopenedForNominations (e2e)', () => {
  let db: Db;
  let service: CompetitionsQueriesService;

  beforeAll(async () => {
    db = await connectTestDb();
    const moduleRef = await Test.createTestingModule({
      imports: [makeDbModule(db), CompetitionsQueriesModule],
    }).compile();
    service = moduleRef.get(CompetitionsQueriesService);
  });

  beforeEach(async () => {
    await resetGameDataTables(db);
  });

  afterAll(async () => {
    await closeTestDb(db);
  });

  async function search(prefix = '', limit = 25): Promise<string[]> {
    const rows = await service.searchUnopenedForNominations(prefix, limit);
    return rows.map((row) => row.name);
  }

  it('returns only the competitions of the group an accepting trophy names', async () => {
    const { groupId, competitionId } = await seed(db);
    await addTrophy(db, { competitionGroupId: groupId });

    await expect(service.searchUnopenedForNominations('', 25)).resolves.toEqual(
      [
        {
          id: competitionId,
          name: 'Season A 1',
          leagueName: 'League A',
          startDate: '2020-02-01',
          endDate: null,
        },
      ],
    );
  });

  it('ignores a trophy that does not accept nominations', async () => {
    const { groupId } = await seed(db);
    await addTrophy(db, { competitionGroupId: groupId }, false);

    await expect(search()).resolves.toEqual([]);
  });

  it('leaves out a competition that already has a stage', async () => {
    const { groupId, competitionId } = await seed(db);
    await addTrophy(db, { competitionGroupId: groupId });
    await db
      .insert(competitionNominations)
      .values({ competitionId, stage: 'open' });

    await expect(search()).resolves.toEqual([]);
  });

  it('returns every group of a league-scoped trophy, newest first', async () => {
    const { leagueId } = await seed(db);
    await addTrophy(db, { leagueId });

    await expect(search()).resolves.toEqual(['Season B 1', 'Season A 1']);
  });

  it('honours the prefix and the limit', async () => {
    const { leagueId } = await seed(db);
    await addTrophy(db, { leagueId });

    await expect(search('season a')).resolves.toEqual(['Season A 1']);
    await expect(search('', 1)).resolves.toEqual(['Season B 1']);
  });
});
