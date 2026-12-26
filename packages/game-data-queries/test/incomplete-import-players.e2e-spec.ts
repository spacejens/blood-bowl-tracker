import type { Db } from '@blood-bowl-tracker/db';
import {
  coaches,
  DB,
  eras,
  externalSystems,
  leagues,
  playerExternalIds,
  players,
  positions,
  races,
  teamEras,
  teams,
} from '@blood-bowl-tracker/db';
import {
  closeTestDb,
  resetGameDataTables,
} from '@blood-bowl-tracker/db/test-helpers';
import {
  BBL_EXTERNAL_SYSTEM_NAME,
  TP_EXTERNAL_SYSTEM_NAME,
} from '@blood-bowl-tracker/domain-enums';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { IncompleteImportPlayersService } from '../src/players/incomplete-import-players.service';
import { connectTestDb, insertOne } from './e2e-database';

interface Seed {
  tpSystemId: number;
  bblSystemId: number;
  teamEraId: number;
  linemanId: number;
  starId: number;
}

/** One team-era without players, a regular and a star position. */
async function seed(db: Db): Promise<Seed> {
  const [tp, bbl] = await db
    .insert(externalSystems)
    .values([
      { name: TP_EXTERNAL_SYSTEM_NAME, category: 'imported_data_source' },
      { name: BBL_EXTERNAL_SYSTEM_NAME, category: 'imported_data_source' },
    ])
    .returning();
  const league = await insertOne(
    db.insert(leagues).values({ name: 'L' }).returning(),
  );
  const era = await insertOne(
    db
      .insert(eras)
      .values({ name: 'Third', leagueId: league.id, startDate: '2020-01-01' })
      .returning(),
  );
  const coach = await insertOne(
    db.insert(coaches).values({ name: 'C' }).returning(),
  );
  const race = await insertOne(
    db.insert(races).values({ name: 'Human' }).returning(),
  );
  const team = await insertOne(
    db
      .insert(teams)
      .values({ name: 'T', raceId: race.id, coachId: coach.id })
      .returning(),
  );
  const teamEra = await insertOne(
    db.insert(teamEras).values({ teamId: team.id, eraId: era.id }).returning(),
  );
  const [lineman, star] = await db
    .insert(positions)
    .values([
      { name: 'Lineman', isStarPlayer: false },
      { name: 'Star', isStarPlayer: true },
    ])
    .returning();
  return {
    tpSystemId: defined(tp).id,
    bblSystemId: defined(bbl).id,
    teamEraId: teamEra.id,
    linemanId: defined(lineman).id,
    starId: defined(star).id,
  };
}

describe('Counting players with incomplete import data (real Postgres)', () => {
  let db: Db;
  let service: IncompleteImportPlayersService;
  let seeded: Seed;

  /** Stores a player with complete data, apart from the given overrides. */
  const addPlayer = async (
    externalSystemIds: number[],
    overrides: Partial<typeof players.$inferInsert> = {},
  ) => {
    const player = await insertOne(
      db
        .insert(players)
        .values({
          name: 'Player',
          teamEraId: seeded.teamEraId,
          positionId: seeded.linemanId,
          move: 6,
          strength: 3,
          agility: 3,
          passing: 4,
          armour: 9,
          sppTotal: 8,
          sppAdjustment: 0,
          status: 'active',
          ...overrides,
        })
        .returning(),
    );
    await db.insert(playerExternalIds).values(
      externalSystemIds.map((externalSystemId) => ({
        playerId: player.id,
        externalSystemId,
        externalId: String(player.id),
      })),
    );
  };

  const counts = async () =>
    (await service.findTeamsWithIncompletePlayers()).map(
      (row) => row.incompletePlayerCount,
    );

  beforeAll(async () => {
    db = await connectTestDb();
  });

  afterAll(async () => {
    await closeTestDb(db);
  });

  beforeEach(async () => {
    await resetGameDataTables(db);
    seeded = await seed(db);
    const moduleRef = await Test.createTestingModule({
      providers: [
        IncompleteImportPlayersService,
        { provide: DB, useValue: db },
      ],
    }).compile();
    service = moduleRef.get(IncompleteImportPlayersService);
  });

  it('counts a complete TP player with an SPP adjustment', async () => {
    await addPlayer([seeded.tpSystemId], { sppAdjustment: 3 });

    expect(await counts()).toEqual([1]);
  });

  it('does not count a complete BBL player with an SPP adjustment', async () => {
    await addPlayer([seeded.bblSystemId], { sppAdjustment: 3 });

    expect(await counts()).toEqual([]);
  });

  it('does not count a complete TP player whose SPP adjustment is zero', async () => {
    await addPlayer([seeded.tpSystemId]);

    expect(await counts()).toEqual([]);
  });

  it('does not count a star player with an SPP adjustment', async () => {
    await addPlayer([seeded.tpSystemId], {
      positionId: seeded.starId,
      sppAdjustment: 3,
    });

    expect(await counts()).toEqual([]);
  });

  it('counts a player once who has both kinds of gap and several external ids', async () => {
    await addPlayer([seeded.tpSystemId, seeded.bblSystemId], {
      move: 0,
      sppAdjustment: 3,
    });

    expect(await counts()).toEqual([1]);
  });

  it('still counts a BBL player with missing data', async () => {
    await addPlayer([seeded.bblSystemId], { sppAdjustment: null });

    expect(await counts()).toEqual([1]);
  });
});
