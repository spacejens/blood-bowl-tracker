import 'reflect-metadata';

import type { Db } from '@blood-bowl-tracker/db';
import { DB } from '@blood-bowl-tracker/db';
import {
  closeTestDb,
  resetGameDataTables,
} from '@blood-bowl-tracker/db/test-helpers';
import { FACT_SCOPE_ALL_TIME } from '@blood-bowl-tracker/game-data';
import { Test } from '@nestjs/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { CoachMatchGapsService } from '../src/coaches/coach-match-gaps.service';
import { connectTestDb } from './e2e-database';
import {
  joinEra,
  planMatch,
  playMatches,
  seedLeague,
  seedTeam,
} from './match-fixtures';

describe('Coach match gaps against real Postgres', () => {
  let db: Db;
  let gaps: CoachMatchGapsService;

  beforeAll(async () => {
    db = await connectTestDb();
  });

  afterAll(async () => {
    await closeTestDb(db);
  });

  beforeEach(async () => {
    await resetGameDataTables(db);
    const moduleRef = await Test.createTestingModule({
      providers: [CoachMatchGapsService, { provide: DB, useValue: db }],
    }).compile();
    gaps = moduleRef.get(CoachMatchGapsService);
  });

  it('builds the gap query and ignores an upcoming match', async () => {
    const league = await seedLeague(db, 'Gaps');
    const home = await joinEra(db, await seedTeam(db, 'Home'), league.eraId);
    const away = await joinEra(db, await seedTeam(db, 'Away'), league.eraId);
    // Played matches are one day apart.
    await playMatches(db, {
      count: 3,
      competitionId: league.competitionId,
      sides: [
        { teamEraId: home, score: 1 },
        { teamEraId: away, score: 1 },
      ],
    });
    await planMatch(db, {
      competitionId: league.competitionId,
      teamEraIds: [home, away],
      scheduledAt: new Date('2027-01-05T19:00:00Z'),
    });

    const rows = await gaps.getGapBetweenMatchesByCoachDescending(
      FACT_SCOPE_ALL_TIME,
      10,
    );

    expect(rows.map((row) => row.count)).toEqual([1, 1]);
  });
});
