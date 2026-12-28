import 'reflect-metadata';

import type { Db } from '@blood-bowl-tracker/db';
import { DB, eras } from '@blood-bowl-tracker/db';
import {
  closeTestDb,
  resetGameDataTables,
} from '@blood-bowl-tracker/db/test-helpers';
import type { FactScope } from '@blood-bowl-tracker/game-data';
import { FACT_SCOPE_ALL_TIME } from '@blood-bowl-tracker/game-data';
import { Test } from '@nestjs/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { CoachParticipationCountsService } from '../src/coaches/coach-participation-counts.service';
import { connectTestDb, insertOne } from './e2e-database';
import { joinEra, seedCoach, seedLeague, seedTeam } from './match-fixtures';

describe('CoachParticipationCountsService.listCoachesWithTeamCount (real Postgres)', () => {
  let db: Db;
  let service: CoachParticipationCountsService;
  let leagueId: number;
  let firstEraId: number;
  let secondEraId: number;

  beforeAll(async () => {
    db = await connectTestDb();
  });

  afterAll(async () => {
    await closeTestDb(db);
  });

  beforeEach(async () => {
    await resetGameDataTables(db);
    const league = await seedLeague(db, 'A');
    const otherLeague = await seedLeague(db, 'B');
    leagueId = league.leagueId;
    firstEraId = league.eraId;
    const secondEra = await insertOne(
      db
        .insert(eras)
        .values({ name: 'Era A2', leagueId, startDate: '2021-01-01' })
        .returning(),
    );
    secondEraId = secondEra.id;

    // No match is played anywhere: having a team is enough to be listed.
    const alice = await seedCoach(db, 'Alice');
    const bob = await seedCoach(db, 'Bob');
    await seedCoach(db, 'Teamless');
    // Reavers exist in both eras of the league, so they join to two rows.
    const reavers = await seedTeam(db, 'Reavers', alice);
    await joinEra(db, reavers, firstEraId);
    await joinEra(db, reavers, secondEraId);
    const grinders = await seedTeam(db, 'Grinders', alice);
    await joinEra(db, grinders, firstEraId);
    const wanderers = await seedTeam(db, 'Wanderers', alice);
    await joinEra(db, wanderers, otherLeague.eraId);
    const mercenaries = await seedTeam(db, 'Mercenaries', bob);
    await joinEra(db, mercenaries, otherLeague.eraId);

    const moduleRef = await Test.createTestingModule({
      providers: [
        CoachParticipationCountsService,
        { provide: DB, useValue: db },
      ],
    }).compile();
    service = moduleRef.get(CoachParticipationCountsService);
  });

  /** Team count by coach name: the query promises no order. */
  async function teamCounts(scope: FactScope): Promise<Record<string, number>> {
    const rows = await service.listCoachesWithTeamCount(scope);
    // A coach listed twice would otherwise collapse into one entry.
    expect(new Set(rows.map((row) => row.id)).size).toBe(rows.length);
    return Object.fromEntries(rows.map((row) => [row.name, row.teamCount]));
  }

  it('lists every coach when unscoped, including one with no team', async () => {
    await expect(teamCounts(FACT_SCOPE_ALL_TIME)).resolves.toEqual({
      Alice: 3,
      Bob: 1,
      Teamless: 0,
    });
  });

  it('counts a team once in a league, even when it was in two of its eras', async () => {
    await expect(teamCounts({ leagueId })).resolves.toEqual({ Alice: 2 });
  });

  it('counts only the teams that existed in the era', async () => {
    await expect(teamCounts({ eraId: firstEraId })).resolves.toEqual({
      Alice: 2,
    });
    await expect(teamCounts({ eraId: secondEraId })).resolves.toEqual({
      Alice: 1,
    });
  });
});
