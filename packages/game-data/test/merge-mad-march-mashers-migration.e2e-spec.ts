/// <reference types="node" />
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { Db } from '@blood-bowl-tracker/db';
import {
  asc,
  coaches,
  eq,
  eras,
  externalSystems,
  leagues,
  races,
  sql,
  teamEraExternalIds,
  teamEras,
  teamErasHistory,
  teamExternalIds,
  teamExternalIdsHistory,
  teams,
  teamsHistory,
} from '@blood-bowl-tracker/db';
import {
  closeTestDb,
  resetGameDataTables,
} from '@blood-bowl-tracker/db/test-helpers';
import { defined } from '@blood-bowl-tracker/test-support';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { connectTestDb, insertOne } from './e2e-database';

const MIGRATIONS_DIR = join(__dirname, '../../db/migrations');

const SURVIVOR = 'Mad Marsh Mashers';
const DUPLICATE = 'Mad March Mashers';

function migrationStatements(): string[] {
  const folder = readdirSync(MIGRATIONS_DIR).find((name) =>
    name.endsWith('_merge_mad_march_mashers'),
  );
  if (folder === undefined) {
    throw new Error('No merge_mad_march_mashers migration was found.');
  }
  return readFileSync(join(MIGRATIONS_DIR, folder, 'migration.sql'), 'utf-8')
    .split('--> statement-breakpoint')
    .map((statement) => statement.trim())
    .filter((statement) => statement.length > 0);
}

async function runMigration(db: Db): Promise<void> {
  const statements = migrationStatements();
  if (statements.length === 0) {
    throw new Error('The merge_mad_march_mashers migration is empty.');
  }
  for (const statement of statements) {
    await db.execute(sql.raw(statement));
  }
}

interface Seeded {
  survivorId: number;
  duplicateId: number;
  survivorEraId: number;
  duplicateEraId: number;
  sharedEraTargetId: number;
  nameSystemId: number;
  tpSystemId: number;
  raceId: number;
  coachId: number;
  otherCoachId: number;
}

async function seed(db: Db): Promise<Seeded> {
  const [nameSystem, tpSystem] = await db
    .insert(externalSystems)
    .values([
      { name: 'Name', category: 'bookkeeping' },
      { name: 'TP', category: 'imported_data_source' },
    ])
    .returning();
  const league = await insertOne(
    db.insert(leagues).values({ name: 'L' }).returning(),
  );
  const [eraOne, eraFour] = await db
    .insert(eras)
    .values([
      { name: 'Era 1', leagueId: league.id, startDate: '2020-01-01' },
      { name: 'Era 4', leagueId: league.id, startDate: '2023-01-01' },
    ])
    .returning();
  const race = await insertOne(
    db.insert(races).values({ name: 'R' }).returning(),
  );
  const [coach, otherCoach] = await db
    .insert(coaches)
    .values([{ name: 'C' }, { name: 'Other' }])
    .returning();
  const [survivor, duplicate] = await db
    .insert(teams)
    .values([
      { name: SURVIVOR, raceId: race.id, coachId: defined(coach).id },
      { name: DUPLICATE, raceId: race.id, coachId: defined(coach).id },
    ])
    .returning();
  // History keeps the inserted version and each updated one; the update gives
  // the duplicate a second teams_history row for the delete to remove.
  await db
    .update(teams)
    .set({ coachId: defined(otherCoach).id })
    .where(eq(teams.id, defined(duplicate).id));
  const [survivorEra, duplicateEra] = await db
    .insert(teamEras)
    .values([
      { teamId: defined(survivor).id, eraId: defined(eraOne).id },
      { teamId: defined(duplicate).id, eraId: defined(eraFour).id },
    ])
    .returning();
  await db.insert(teamExternalIds).values([
    {
      teamId: defined(survivor).id,
      externalSystemId: defined(nameSystem).id,
      externalId: SURVIVOR,
    },
    {
      teamId: defined(survivor).id,
      externalSystemId: defined(tpSystem).id,
      externalId: '100',
    },
    {
      teamId: defined(duplicate).id,
      externalSystemId: defined(nameSystem).id,
      externalId: DUPLICATE,
    },
    {
      teamId: defined(duplicate).id,
      externalSystemId: defined(tpSystem).id,
      externalId: '200',
    },
  ]);
  await db.insert(teamEraExternalIds).values({
    teamEraId: defined(duplicateEra).id,
    externalSystemId: defined(tpSystem).id,
    externalId: 'roster-200',
  });
  return {
    survivorId: defined(survivor).id,
    duplicateId: defined(duplicate).id,
    survivorEraId: defined(survivorEra).id,
    duplicateEraId: defined(duplicateEra).id,
    sharedEraTargetId: defined(eraFour).id,
    nameSystemId: defined(nameSystem).id,
    tpSystemId: defined(tpSystem).id,
    raceId: race.id,
    coachId: defined(coach).id,
    otherCoachId: defined(otherCoach).id,
  };
}

async function teamExternalIdsOf(db: Db, teamId: number): Promise<string[]> {
  const rows = await db
    .select({ externalId: teamExternalIds.externalId })
    .from(teamExternalIds)
    .where(eq(teamExternalIds.teamId, teamId));
  return rows.map((row) => row.externalId).sort();
}

async function snapshot(db: Db) {
  return {
    teams: await db
      .select({ id: teams.id, name: teams.name, coachId: teams.coachId })
      .from(teams)
      .orderBy(asc(teams.id)),
    teamEras: await db
      .select({
        id: teamEras.id,
        teamId: teamEras.teamId,
        eraId: teamEras.eraId,
      })
      .from(teamEras)
      .orderBy(asc(teamEras.id)),
    teamExternalIds: await db
      .select({
        id: teamExternalIds.id,
        teamId: teamExternalIds.teamId,
        externalId: teamExternalIds.externalId,
      })
      .from(teamExternalIds)
      .orderBy(asc(teamExternalIds.id)),
    teamEraExternalIds: await db
      .select()
      .from(teamEraExternalIds)
      .orderBy(asc(teamEraExternalIds.id)),
    teamsHistory: (await db.select().from(teamsHistory)).length,
    teamErasHistory: (await db.select().from(teamErasHistory)).length,
    teamExternalIdsHistory: (await db.select().from(teamExternalIdsHistory))
      .length,
  };
}

describe('merge_mad_march_mashers migration (real Postgres)', () => {
  let db: Db;
  let ids: Seeded;

  beforeAll(async () => {
    db = await connectTestDb();
  });

  afterAll(async () => {
    await closeTestDb(db);
  });

  beforeEach(async () => {
    await resetGameDataTables(db);
    ids = await seed(db);
  });

  it("moves the duplicate's team era to the survivor", async () => {
    await runMigration(db);

    const era = defined(
      (
        await db
          .select()
          .from(teamEras)
          .where(eq(teamEras.id, ids.duplicateEraId))
      )[0],
    );
    expect(era.teamId).toBe(ids.survivorId);
  });

  it("keeps the moved team era's external ids on it", async () => {
    await runMigration(db);

    const rows = await db
      .select()
      .from(teamEraExternalIds)
      .where(eq(teamEraExternalIds.teamEraId, ids.duplicateEraId));
    expect(rows.map((row) => row.externalId)).toEqual(['roster-200']);
  });

  it("moves the duplicate's Name and TP ids to the survivor", async () => {
    await runMigration(db);

    expect(await teamExternalIdsOf(db, ids.survivorId)).toEqual(
      ['100', '200', DUPLICATE, SURVIVOR].sort(),
    );
  });

  it('moves an external id added to the duplicate just before the migration', async () => {
    await db.insert(teamExternalIds).values({
      teamId: ids.duplicateId,
      externalSystemId: ids.tpSystemId,
      externalId: '201',
    });

    await runMigration(db);

    expect(await teamExternalIdsOf(db, ids.survivorId)).toContain('201');
  });

  it('deletes the duplicate row and its teams_history rows', async () => {
    expect(
      await db
        .select()
        .from(teamsHistory)
        .where(eq(teamsHistory.id, ids.duplicateId)),
    ).toHaveLength(2);

    await runMigration(db);

    expect(
      await db.select().from(teams).where(eq(teams.id, ids.duplicateId)),
    ).toEqual([]);
    expect(
      await db
        .select()
        .from(teamsHistory)
        .where(eq(teamsHistory.id, ids.duplicateId)),
    ).toEqual([]);
  });

  it('keeps the survivor name, race and coach', async () => {
    await runMigration(db);

    const [survivor] = await db
      .select()
      .from(teams)
      .where(eq(teams.id, ids.survivorId));
    expect(survivor).toMatchObject({
      name: SURVIVOR,
      raceId: ids.raceId,
      coachId: ids.coachId,
    });
  });

  it('records the move in the team era and external id history', async () => {
    await runMigration(db);

    const eraHistory = await db
      .select()
      .from(teamErasHistory)
      .where(eq(teamErasHistory.id, ids.duplicateEraId));
    expect(eraHistory.map((row) => row.team_id).sort()).toEqual(
      [ids.duplicateId, ids.survivorId].sort(),
    );
    const idHistory = await db
      .select()
      .from(teamExternalIdsHistory)
      .where(eq(defined(teamExternalIdsHistory.team_id), ids.duplicateId));
    expect(idHistory.map((row) => row.external_id).sort()).toEqual(
      ['200', DUPLICATE].sort(),
    );
  });

  it('re-enables team history tracking afterwards', async () => {
    await runMigration(db);

    await db
      .update(teams)
      .set({ coachId: ids.otherCoachId })
      .where(eq(teams.id, ids.survivorId));

    expect(
      await db
        .select()
        .from(teamsHistory)
        .where(eq(teamsHistory.id, ids.survivorId)),
    ).toHaveLength(2);
  });

  it('does nothing when the survivor is absent', async () => {
    await db
      .update(teams)
      .set({ name: 'Someone Else' })
      .where(eq(teams.id, ids.survivorId));
    const before = await snapshot(db);

    await runMigration(db);

    expect(await snapshot(db)).toEqual(before);
  });

  it('does nothing when the duplicate is absent', async () => {
    await db
      .update(teams)
      .set({ name: 'Someone Else' })
      .where(eq(teams.id, ids.duplicateId));
    const before = await snapshot(db);

    await runMigration(db);

    expect(await snapshot(db)).toEqual(before);
  });

  it('does nothing on an empty database', async () => {
    await resetGameDataTables(db);

    await expect(runMigration(db)).resolves.toBeUndefined();
  });

  it('does nothing when both teams already have a team era in the same era', async () => {
    await db
      .insert(teamEras)
      .values({ teamId: ids.survivorId, eraId: ids.sharedEraTargetId });
    const before = await snapshot(db);

    await runMigration(db);

    expect(await snapshot(db)).toEqual(before);
  });

  it.each([SURVIVOR, DUPLICATE])(
    'does nothing when %s matches several rows',
    async (name) => {
      await db
        .insert(teams)
        .values({ name, raceId: ids.raceId, coachId: ids.coachId });
      const before = await snapshot(db);

      await runMigration(db);

      expect(await snapshot(db)).toEqual(before);
    },
  );

  it('leaves history checks deferred for statements after it in the same transaction', async () => {
    await db.transaction(async (tx) => {
      for (const statement of migrationStatements()) {
        await tx.execute(sql.raw(statement));
      }
      await expect(
        tx
          .insert(teams)
          .values({
            name: 'Later Team',
            raceId: ids.raceId,
            coachId: ids.coachId,
          })
          .returning({ id: teams.id }),
      ).resolves.toHaveLength(1);
    });
  });

  it('changes nothing when run twice', async () => {
    await runMigration(db);
    const once = await snapshot(db);

    await runMigration(db);

    expect(await snapshot(db)).toEqual(once);
  });
});
