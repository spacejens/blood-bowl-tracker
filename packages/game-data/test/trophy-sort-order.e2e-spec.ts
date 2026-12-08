/// <reference types="node" />
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { Db } from '@blood-bowl-tracker/db';
import { leagues, sql, trophies } from '@blood-bowl-tracker/db';
import {
  closeTestDb,
  resetGameDataTables,
} from '@blood-bowl-tracker/db/test-helpers';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { connectTestDb } from './e2e-database';

const MIGRATIONS_DIR = join(__dirname, '../../db/migrations');

/** The migration's seeding UPDATE, run again against each test's rows. */
function seedStatement(): string {
  const folder = readdirSync(MIGRATIONS_DIR).find((name) =>
    name.endsWith('_add_trophies_sort_order'),
  );
  if (folder === undefined) {
    throw new Error('No add_trophies_sort_order migration was found.');
  }
  const statement = readFileSync(
    join(MIGRATIONS_DIR, folder, 'migration.sql'),
    'utf-8',
  )
    .split('--> statement-breakpoint')
    .find((part) => part.includes('UPDATE'));
  if (statement === undefined) {
    throw new Error('The add_trophies_sort_order migration seeds nothing.');
  }
  return statement;
}

describe('trophies.sort_order migration seed (real Postgres)', () => {
  let db: Db;

  beforeAll(async () => {
    db = await connectTestDb();
  });

  afterAll(async () => {
    await closeTestDb(db);
  });

  beforeEach(async () => {
    await resetGameDataTables(db);
  });

  it('seeds team trophies with 1000 and player trophies with 2000', async () => {
    const [league] = await db
      .insert(leagues)
      .values({ name: 'Test League' })
      .returning();
    await db.insert(trophies).values([
      {
        name: 'Team Cup',
        recipientKind: 'team',
        leagueId: league.id,
        awardRuleKind: 'manual',
        awardProcedure: 'By hand.',
        sortOrder: 0,
      },
      {
        name: 'Player Medal',
        recipientKind: 'player',
        leagueId: league.id,
        awardRuleKind: 'manual',
        awardProcedure: 'By hand.',
        sortOrder: 0,
      },
    ]);

    await db.execute(sql.raw(seedStatement()));

    const rows = await db
      .select({ name: trophies.name, sortOrder: trophies.sortOrder })
      .from(trophies)
      .orderBy(trophies.name);
    expect(rows).toEqual([
      { name: 'Player Medal', sortOrder: 2000 },
      { name: 'Team Cup', sortOrder: 1000 },
    ]);
  });
});
