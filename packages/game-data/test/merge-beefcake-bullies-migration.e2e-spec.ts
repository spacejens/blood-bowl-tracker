/// <reference types="node" />
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { Db } from '@blood-bowl-tracker/db';
import {
  asc,
  coaches,
  DB,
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
import { Test } from '@nestjs/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { TeamNameCasingService } from '../src/teams/team-name-casing.service';
import { TeamsService } from '../src/teams/teams.service';
import { connectTestDb, insertOne } from './e2e-database';

const MIGRATIONS_DIR = join(__dirname, '../../db/migrations');

const SURVIVOR = 'Beefcake Bullies';
const DUPLICATE = 'BEEFCAKE BULLIES';

function migrationStatements(): string[] {
  const folder = readdirSync(MIGRATIONS_DIR).find((name) =>
    name.endsWith('_merge_beefcake_bullies'),
  );
  if (folder === undefined) {
    throw new Error('No merge_beefcake_bullies migration was found.');
  }
  return readFileSync(join(MIGRATIONS_DIR, folder, 'migration.sql'), 'utf-8')
    .split('--> statement-breakpoint')
    .map((statement) => statement.trim())
    .filter((statement) => statement.length > 0);
}

async function runMigration(db: Db): Promise<void> {
  const statements = migrationStatements();
  if (statements.length === 0) {
    throw new Error('The merge_beefcake_bullies migration is empty.');
  }
  for (const statement of statements) {
    await db.execute(sql.raw(statement));
  }
}

interface Seeded {
  survivorId: number;
  duplicateId: number;
  duplicateTeamEraId: number;
  fourthEraId: number;
  nameSystemId: number;
  tpSystemId: number;
  raceId: number;
  otherRaceId: number;
  coachId: number;
  otherCoachId: number;
}

async function seed(db: Db): Promise<Seeded> {
  const nameSystem = await insertOne(
    db
      .insert(externalSystems)
      .values({ name: 'Name', category: 'bookkeeping' })
      .returning(),
  );
  const tpSystem = await insertOne(
    db
      .insert(externalSystems)
      .values({ name: 'TP', category: 'imported_data_source' })
      .returning(),
  );
  const league = await insertOne(
    db.insert(leagues).values({ name: 'L' }).returning(),
  );
  const firstEra = await insertOne(
    db
      .insert(eras)
      .values({ name: 'Era 1', leagueId: league.id, startDate: '2020-01-01' })
      .returning(),
  );
  const secondEra = await insertOne(
    db
      .insert(eras)
      .values({ name: 'Era 2', leagueId: league.id, startDate: '2021-01-01' })
      .returning(),
  );
  const fourthEra = await insertOne(
    db
      .insert(eras)
      .values({ name: 'Era 4', leagueId: league.id, startDate: '2023-01-01' })
      .returning(),
  );
  const race = await insertOne(
    db.insert(races).values({ name: 'R' }).returning(),
  );
  const otherRace = await insertOne(
    db.insert(races).values({ name: 'Other R' }).returning(),
  );
  const coach = await insertOne(
    db.insert(coaches).values({ name: 'C' }).returning(),
  );
  const otherCoach = await insertOne(
    db.insert(coaches).values({ name: 'Other C' }).returning(),
  );
  const survivor = await insertOne(
    db
      .insert(teams)
      .values({ name: SURVIVOR, raceId: race.id, coachId: coach.id })
      .returning(),
  );
  const duplicate = await insertOne(
    db
      .insert(teams)
      .values({ name: DUPLICATE, raceId: race.id, coachId: otherCoach.id })
      .returning(),
  );
  // History keeps the inserted version and each updated one; the update gives
  // the duplicate a second teams_history row for the delete to remove, and
  // leaves both teams with the same coach, as the merge requires.
  await db
    .update(teams)
    .set({ coachId: coach.id })
    .where(eq(teams.id, duplicate.id));
  await db.insert(teamEras).values([
    { teamId: survivor.id, eraId: firstEra.id },
    { teamId: survivor.id, eraId: secondEra.id },
  ]);
  const duplicateTeamEra = await insertOne(
    db
      .insert(teamEras)
      .values({ teamId: duplicate.id, eraId: fourthEra.id })
      .returning(),
  );
  await db.insert(teamExternalIds).values([
    {
      teamId: survivor.id,
      externalSystemId: nameSystem.id,
      externalId: SURVIVOR,
    },
    { teamId: survivor.id, externalSystemId: tpSystem.id, externalId: '100' },
    {
      teamId: duplicate.id,
      externalSystemId: nameSystem.id,
      externalId: DUPLICATE,
    },
    { teamId: duplicate.id, externalSystemId: tpSystem.id, externalId: '200' },
  ]);
  await db.insert(teamEraExternalIds).values({
    teamEraId: duplicateTeamEra.id,
    externalSystemId: tpSystem.id,
    externalId: 'roster-200',
  });
  return {
    survivorId: survivor.id,
    duplicateId: duplicate.id,
    duplicateTeamEraId: duplicateTeamEra.id,
    fourthEraId: fourthEra.id,
    nameSystemId: nameSystem.id,
    tpSystemId: tpSystem.id,
    raceId: race.id,
    otherRaceId: otherRace.id,
    coachId: coach.id,
    otherCoachId: otherCoach.id,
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
    teams: await db.select().from(teams).orderBy(asc(teams.id)),
    teamEras: await db.select().from(teamEras).orderBy(asc(teamEras.id)),
    teamExternalIds: await db
      .select()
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

describe('merge_beefcake_bullies migration (real Postgres)', () => {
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

  async function expectMigrationChangesNothing(): Promise<void> {
    const before = await snapshot(db);

    await runMigration(db);

    expect(await snapshot(db)).toEqual(before);
  }

  it("moves the duplicate's team era to the survivor", async () => {
    await runMigration(db);

    const rows = await db
      .select({ teamId: teamEras.teamId })
      .from(teamEras)
      .where(eq(teamEras.id, ids.duplicateTeamEraId));
    expect(rows).toEqual([{ teamId: ids.survivorId }]);
    expect(
      await db
        .select()
        .from(teamEras)
        .where(eq(teamEras.teamId, ids.survivorId)),
    ).toHaveLength(3);
  });

  it("keeps the moved team era's external ids on it", async () => {
    await runMigration(db);

    const rows = await db
      .select()
      .from(teamEraExternalIds)
      .where(eq(teamEraExternalIds.teamEraId, ids.duplicateTeamEraId));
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
    const duplicateHistory = () =>
      db
        .select()
        .from(teamsHistory)
        .where(eq(teamsHistory.id, ids.duplicateId));
    expect(await duplicateHistory()).toHaveLength(2);

    await runMigration(db);

    expect(
      await db.select().from(teams).where(eq(teams.id, ids.duplicateId)),
    ).toEqual([]);
    expect(await duplicateHistory()).toEqual([]);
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
      .where(eq(teamErasHistory.id, ids.duplicateTeamEraId));
    expect(new Set(eraHistory.map((row) => row.team_id))).toEqual(
      new Set([ids.duplicateId, ids.survivorId]),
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

  it('lets a later import of the all-caps team resolve to the survivor without renaming it', async () => {
    await runMigration(db);
    const moduleRef = await Test.createTestingModule({
      providers: [
        TeamsService,
        TeamNameCasingService,
        { provide: DB, useValue: db },
      ],
    }).compile();

    const { team, created } = await moduleRef.get(TeamsService).upsert({
      name: DUPLICATE,
      raceId: ids.raceId,
      coachId: ids.coachId,
      eras: [ids.fourthEraId],
      externalIds: [
        { externalSystemId: ids.nameSystemId, externalId: DUPLICATE },
        { externalSystemId: ids.tpSystemId, externalId: '200' },
      ],
    });

    expect(created).toBe(false);
    expect(team).toMatchObject({ id: ids.survivorId, name: SURVIVOR });
    expect(team.eras).toHaveLength(3);
    expect(await db.select().from(teams)).toHaveLength(1);
  });

  it("keeps the moved era when the survivor's own ids are imported again", async () => {
    await runMigration(db);
    const moduleRef = await Test.createTestingModule({
      providers: [
        TeamsService,
        TeamNameCasingService,
        { provide: DB, useValue: db },
      ],
    }).compile();

    const { team, created } = await moduleRef.get(TeamsService).upsert({
      name: SURVIVOR,
      raceId: ids.raceId,
      coachId: ids.coachId,
      eras: [],
      externalIds: [
        { externalSystemId: ids.nameSystemId, externalId: SURVIVOR },
        { externalSystemId: ids.tpSystemId, externalId: '100' },
      ],
    });

    expect(created).toBe(false);
    expect(team.id).toBe(ids.survivorId);
    expect(team.eras.map((era) => era.eraId)).toContain(ids.fourthEraId);
  });

  it.each([SURVIVOR, DUPLICATE])(
    'does nothing when %s is absent',
    async (name) => {
      await db
        .update(teams)
        .set({ name: 'Someone Else' })
        .where(eq(teams.name, name));

      await expectMigrationChangesNothing();
    },
  );

  it('does nothing on an empty database', async () => {
    await resetGameDataTables(db);

    await expect(runMigration(db)).resolves.toBeUndefined();
  });

  it.each([SURVIVOR, DUPLICATE])(
    'does nothing when %s matches several rows',
    async (name) => {
      await db
        .insert(teams)
        .values({ name, raceId: ids.raceId, coachId: ids.coachId });

      await expectMigrationChangesNothing();
    },
  );

  it('does nothing when both teams already have a team era in the same era', async () => {
    await db
      .insert(teamEras)
      .values({ teamId: ids.survivorId, eraId: ids.fourthEraId });

    await expectMigrationChangesNothing();
  });

  it('does nothing when the teams have different coaches', async () => {
    await db
      .update(teams)
      .set({ coachId: ids.otherCoachId })
      .where(eq(teams.id, ids.duplicateId));

    await expectMigrationChangesNothing();
  });

  it('does nothing when the teams have different races', async () => {
    await db
      .update(teams)
      .set({ raceId: ids.otherRaceId })
      .where(eq(teams.id, ids.duplicateId));

    await expectMigrationChangesNothing();
  });

  it.each(['teams', 'team_eras', 'teams_external_ids'])(
    'blocks %s writes from other connections while the guards are checked',
    async (table) => {
      // A tripped guard stops before any write, so the lock seen here can
      // only be the one taken for the guards.
      await db
        .update(teams)
        .set({ coachId: ids.otherCoachId })
        .where(eq(teams.id, ids.duplicateId));

      await db.transaction(async (tx) => {
        for (const statement of migrationStatements()) {
          await tx.execute(sql.raw(statement));
        }

        await expect(
          db.transaction(async (other) => {
            await other.execute(
              sql.raw(
                `LOCK TABLE "game_data"."${table}" IN ROW EXCLUSIVE MODE NOWAIT`,
              ),
            );
          }),
          // lock_not_available
        ).rejects.toMatchObject({ cause: { code: '55P03' } });
      });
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

    await expectMigrationChangesNothing();
  });
});
