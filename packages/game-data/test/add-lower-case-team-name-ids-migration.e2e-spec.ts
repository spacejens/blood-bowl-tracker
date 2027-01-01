/// <reference types="node" />
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { Db } from '@blood-bowl-tracker/db';
import {
  asc,
  coaches,
  DB,
  eq,
  externalSystems,
  races,
  sql,
  teamExternalIds,
  teamExternalIdsHistory,
  teams,
} from '@blood-bowl-tracker/db';
import {
  closeTestDb,
  resetGameDataTables,
} from '@blood-bowl-tracker/db/test-helpers';
import { Test } from '@nestjs/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { TeamNameCasingService } from '../src/teams/team-name-casing.service';
import { TeamsService } from '../src/teams/teams.service';
import { connectTestDb, insertOne } from './e2e-database';

const MIGRATIONS_DIR = join(__dirname, '../../db/migrations');

function migrationStatements(): string[] {
  const folder = readdirSync(MIGRATIONS_DIR).find((name) =>
    name.endsWith('_add_lower_case_team_name_ids'),
  );
  if (folder === undefined) {
    throw new Error('No add_lower_case_team_name_ids migration was found.');
  }
  return readFileSync(join(MIGRATIONS_DIR, folder, 'migration.sql'), 'utf-8')
    .split('--> statement-breakpoint')
    .map((statement) => statement.trim())
    .filter((statement) => statement.length > 0);
}

async function runMigration(db: Db): Promise<void> {
  const statements = migrationStatements();
  if (statements.length === 0) {
    throw new Error('The add_lower_case_team_name_ids migration is empty.');
  }
  for (const statement of statements) {
    await db.execute(sql.raw(statement));
  }
}

interface Seeded {
  nameSystemId: number;
  tpSystemId: number;
  raceId: number;
  coachId: number;
}

describe('add_lower_case_team_name_ids migration (real Postgres)', () => {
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
    const race = await insertOne(
      db.insert(races).values({ name: 'R' }).returning(),
    );
    const coach = await insertOne(
      db.insert(coaches).values({ name: 'C' }).returning(),
    );
    ids = {
      nameSystemId: nameSystem.id,
      tpSystemId: tpSystem.id,
      raceId: race.id,
      coachId: coach.id,
    };
  });

  /** A team holding each of `nameIds` as a Name external id. */
  async function addTeam(name: string, ...nameIds: string[]): Promise<number> {
    const team = await insertOne(
      db
        .insert(teams)
        .values({ name, raceId: ids.raceId, coachId: ids.coachId })
        .returning(),
    );
    await db.insert(teamExternalIds).values(
      nameIds.map((externalId) => ({
        teamId: team.id,
        externalSystemId: ids.nameSystemId,
        externalId,
      })),
    );
    return team.id;
  }

  async function externalIdsOf(teamId: number): Promise<string[]> {
    const rows = await db
      .select({ externalId: teamExternalIds.externalId })
      .from(teamExternalIds)
      .where(eq(teamExternalIds.teamId, teamId));
    return rows.map((row) => row.externalId).sort();
  }

  async function snapshot() {
    return {
      teams: await db.select().from(teams).orderBy(asc(teams.id)),
      teamExternalIds: await db
        .select()
        .from(teamExternalIds)
        .orderBy(asc(teamExternalIds.id)),
      teamExternalIdsHistory: (await db.select().from(teamExternalIdsHistory))
        .length,
    };
  }

  it('adds the lower-case Name id beside the existing one', async () => {
    const teamId = await addTeam('Da Boyz', 'Da Boyz');

    await runMigration(db);

    expect(await externalIdsOf(teamId)).toEqual(['Da Boyz', 'da boyz']);
  });

  it('adds one id to a team holding two casings of its name', async () => {
    const teamId = await addTeam('Da Boyz', 'Da Boyz', 'DA BOYZ');

    await runMigration(db);

    expect(await externalIdsOf(teamId)).toEqual([
      'DA BOYZ',
      'Da Boyz',
      'da boyz',
    ]);
  });

  it('adds nothing when different teams hold ids differing only by case', async () => {
    const first = await addTeam('Da Boyz', 'Da Boyz');
    const second = await addTeam('DA BOYZ', 'DA BOYZ');

    await runMigration(db);

    expect(await externalIdsOf(first)).toEqual(['Da Boyz']);
    expect(await externalIdsOf(second)).toEqual(['DA BOYZ']);
  });

  it('adds nothing when another team already holds the lower-case id', async () => {
    const first = await addTeam('da boyz', 'da boyz');
    const second = await addTeam('Da Boyz', 'Da Boyz');

    await runMigration(db);

    expect(await externalIdsOf(first)).toEqual(['da boyz']);
    expect(await externalIdsOf(second)).toEqual(['Da Boyz']);
  });

  it('lower-cases non-ASCII letters', async () => {
    const teamId = await addTeam('Ångest Älgar Ö', 'Ångest Älgar Ö');

    await runMigration(db);

    expect(await externalIdsOf(teamId)).toContain('ångest älgar ö');
  });

  it.each([
    ['ΟΔΟΣ', 'οδοσ'],
    ['οδος', 'οδοσ'],
    ['İSTANBUL', 'i\u0307stanbul'],
  ])('gives %s the id an importer builds for it', async (name, importerId) => {
    const teamId = await addTeam(name, name);

    await runMigration(db);

    expect(await externalIdsOf(teamId)).toContain(importerId);
  });

  it('changes nothing when run twice', async () => {
    await addTeam('Da Boyz', 'Da Boyz', 'DA BOYZ');
    await runMigration(db);
    const before = await snapshot();

    await runMigration(db);

    expect(await snapshot()).toEqual(before);
  });

  it('lets a later import by lower-case name resolve to the same team', async () => {
    const teamId = await addTeam('Foo', 'Foo');
    await runMigration(db);
    const moduleRef = await Test.createTestingModule({
      providers: [
        TeamsService,
        TeamNameCasingService,
        { provide: DB, useValue: db },
      ],
    }).compile();

    const { team, created } = await moduleRef.get(TeamsService).upsert({
      name: 'FOO',
      raceId: ids.raceId,
      coachId: ids.coachId,
      eras: [],
      externalIds: [
        { externalSystemId: ids.nameSystemId, externalId: 'foo' },
        { externalSystemId: ids.tpSystemId, externalId: 'unknown-tp-id' },
      ],
    });

    expect(created).toBe(false);
    expect(team).toMatchObject({ id: teamId, name: 'Foo' });
    expect(await db.select().from(teams)).toHaveLength(1);
  });
});
