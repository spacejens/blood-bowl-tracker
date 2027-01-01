import 'reflect-metadata';

import type { Db } from '@blood-bowl-tracker/db';
import { DB, eras, players, positions } from '@blood-bowl-tracker/db';
import {
  closeTestDb,
  resetGameDataTables,
} from '@blood-bowl-tracker/db/test-helpers';
import { Test } from '@nestjs/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { StarPlayersService } from '../src/players/star-players.service';
import { LikePatternService } from '../src/shared/like-pattern.service';
import { connectTestDb, insertOne } from './e2e-database';
import { joinEra, seedLeague, seedTeam } from './match-fixtures';

async function seedPosition(
  db: Db,
  name: string,
  isStarPlayer: boolean,
): Promise<number> {
  const position = await insertOne(
    db.insert(positions).values({ name, isStarPlayer }).returning(),
  );
  return position.id;
}

describe('StarPlayersService.getHireTotalsByPositionIds (real Postgres)', () => {
  let db: Db;
  let service: StarPlayersService;

  beforeAll(async () => {
    db = await connectTestDb();
  });

  afterAll(async () => {
    await closeTestDb(db);
  });

  beforeEach(async () => {
    await resetGameDataTables(db);
    const moduleRef = await Test.createTestingModule({
      providers: [
        StarPlayersService,
        LikePatternService,
        { provide: DB, useValue: db },
      ],
    }).compile();
    service = moduleRef.get(StarPlayersService);
  });

  it('counts every hire, and a team once across its eras', async () => {
    const { leagueId, eraId } = await seedLeague(db, 'A');
    const laterEra = await insertOne(
      db
        .insert(eras)
        .values({ name: 'Later era', leagueId, startDate: '2024-01-01' })
        .returning(),
    );
    const reavers = await seedTeam(db, 'Reavers');
    const hoppers = await seedTeam(db, 'Hoppers');
    const reaversEra = await joinEra(db, reavers, eraId);
    const reaversLaterEra = await joinEra(db, reavers, laterEra.id);
    const hoppersEra = await joinEra(db, hoppers, eraId);
    const griff = await seedPosition(db, 'Griff', true);
    const morg = await seedPosition(db, 'Morg', true);
    const lineman = await seedPosition(db, 'Lineman', false);
    await db.insert(players).values([
      { name: 'Griff', positionId: griff, teamEraId: reaversEra },
      { name: 'Griff', positionId: griff, teamEraId: reaversEra },
      { name: 'Griff', positionId: griff, teamEraId: reaversLaterEra },
      { name: 'Griff', positionId: griff, teamEraId: hoppersEra },
      { name: 'Bob', positionId: lineman, teamEraId: hoppersEra },
    ]);

    expect(
      await service.getHireTotalsByPositionIds([griff, morg, lineman]),
    ).toEqual(
      new Map([
        [griff, { hireCount: 4, teamCount: 2 }],
        [morg, { hireCount: 0, teamCount: 0 }],
      ]),
    );
  });
});
