/// <reference types="node" />
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { UpsertTrophy } from '@blood-bowl-tracker/api-contract';
import type { Db } from '@blood-bowl-tracker/db';
import {
  DB,
  externalSystems,
  leagues,
  sql,
  trophies,
} from '@blood-bowl-tracker/db';
import {
  closeTestDb,
  resetGameDataTables,
} from '@blood-bowl-tracker/db/test-helpers';
import { Test } from '@nestjs/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { TrophiesService } from '../src/trophies/trophies.service';
import { TrophyRuleCurationSyncService } from '../src/trophies/trophy-rule-curation-sync.service';
import { connectTestDb, insertOne } from './e2e-database';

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
    const league = await insertOne(
      db.insert(leagues).values({ name: 'Test League' }).returning(),
    );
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

interface Fixtures {
  systemId: number;
  leagueId: number;
}

function gudarnas(
  fixtures: Fixtures,
  overrides: Partial<UpsertTrophy> = {},
): UpsertTrophy {
  return {
    name: 'Gudarnas Förkämpe',
    recipientKind: 'player',
    description: null,
    competitionGroupId: null,
    leagueId: fixtures.leagueId,
    awardRuleKind: 'manual',
    awardProcedure: 'Rolled by hand.',
    awardRuleRole: null,
    awardRuleTieCutoff: null,
    awardRuleThreshold: null,
    awardRuleMeasure: null,
    externalIds: [{ externalSystemId: fixtures.systemId, externalId: 'GF' }],
    ...overrides,
  };
}

describe('trophy sort_order on upsert (real Postgres)', () => {
  let db: Db;
  let service: TrophiesService;
  let fixtures: Fixtures;

  const stored = async (): Promise<number[]> =>
    (await db.select({ sortOrder: trophies.sortOrder }).from(trophies)).map(
      (row) => row.sortOrder,
    );

  beforeAll(async () => {
    db = await connectTestDb();
  });

  afterAll(async () => {
    await closeTestDb(db);
  });

  beforeEach(async () => {
    await resetGameDataTables(db);
    const system = await insertOne(
      db
        .insert(externalSystems)
        .values({ name: 'Manual', category: 'imported_data_source' })
        .returning(),
    );
    const league = await insertOne(
      db.insert(leagues).values({ name: 'Test League' }).returning(),
    );
    fixtures = { systemId: system.id, leagueId: league.id };
    const moduleRef = await Test.createTestingModule({
      providers: [
        TrophiesService,
        TrophyRuleCurationSyncService,
        { provide: DB, useValue: db },
      ],
    }).compile();
    service = moduleRef.get(TrophiesService);
  });

  it('starts a new player trophy that states no sortOrder at 2000', async () => {
    await service.upsert(gudarnas(fixtures));

    expect(await stored()).toEqual([2000]);
  });

  it('stores a stated sortOrder and keeps it when a later upsert omits it', async () => {
    await service.upsert(gudarnas(fixtures, { sortOrder: 320 }));
    await service.upsert(gudarnas(fixtures));

    expect(await stored()).toEqual([320]);
  });

  it('overwrites a stored sortOrder with a newly stated one', async () => {
    await service.upsert(gudarnas(fixtures, { sortOrder: 320 }));
    await service.upsert(gudarnas(fixtures, { sortOrder: 330 }));

    expect(await stored()).toEqual([330]);
  });
});
