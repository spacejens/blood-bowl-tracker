import 'reflect-metadata';

import type { Db } from '@blood-bowl-tracker/db';
import {
  coaches,
  DB,
  eras,
  leagues,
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
import { FACT_SCOPE_ALL_TIME } from '@blood-bowl-tracker/game-data';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { mock } from 'vitest-mock-extended';

import { PlayersQueriesService } from '../src/players/players-queries.service';
import { FoulsSufferedCountsService } from '../src/shared/fouls-suffered-counts.service';
import { MatchEventCountsService } from '../src/shared/match-event-counts.service';
import { MatchOutcomeCountsService } from '../src/shared/match-outcome-counts.service';
import { TrophyAwardCountsService } from '../src/shared/trophy-award-counts.service';
import { TeamsStatisticsService } from '../src/teams/teams-statistics.service';
import { connectTestDb, insertOne } from './e2e-database';

describe('TeamsStatisticsService.countPlayersByTeam (real Postgres)', () => {
  let db: Db;
  let service: TeamsStatisticsService;
  let ids: {
    leagueId: number;
    era1Id: number;
    era2Id: number;
    reaversId: number;
    grindersId: number;
    wanderersId: number;
  };

  beforeAll(async () => {
    db = await connectTestDb();
  });

  afterAll(async () => {
    await closeTestDb(db);
  });

  beforeEach(async () => {
    await resetGameDataTables(db);
    const [league, league2] = await db
      .insert(leagues)
      .values([{ name: 'Test League' }, { name: 'Other League' }])
      .returning();
    const [era1, era2, era3] = await db
      .insert(eras)
      .values([
        {
          name: 'Era 1',
          leagueId: defined(league).id,
          startDate: '2020-01-01',
        },
        {
          name: 'Era 2',
          leagueId: defined(league).id,
          startDate: '2021-01-01',
        },
        {
          name: 'Era 3',
          leagueId: defined(league2).id,
          startDate: '2021-01-01',
        },
      ])
      .returning();
    const coach = await insertOne(
      db.insert(coaches).values({ name: 'Alice' }).returning(),
    );
    const race = await insertOne(
      db.insert(races).values({ name: 'Human' }).returning(),
    );
    const [reavers, grinders, wanderers, mercenaries] = await db
      .insert(teams)
      .values([
        { name: 'Reavers', raceId: race.id, coachId: coach.id },
        { name: 'Grinders', raceId: race.id, coachId: coach.id },
        { name: 'Wanderers', raceId: race.id, coachId: coach.id },
        { name: 'Mercenaries', raceId: race.id, coachId: coach.id },
      ])
      .returning();
    const teamEraRows = await db
      .insert(teamEras)
      .values([
        { teamId: defined(reavers).id, eraId: defined(era1).id },
        { teamId: defined(reavers).id, eraId: defined(era2).id },
        { teamId: defined(grinders).id, eraId: defined(era1).id },
        { teamId: defined(wanderers).id, eraId: defined(era3).id },
        { teamId: defined(mercenaries).id, eraId: defined(era1).id },
      ])
      .returning();
    const reaversE1 = defined(teamEraRows[0]);
    const reaversE2 = defined(teamEraRows[1]);
    const grindersE1 = defined(teamEraRows[2]);
    const wanderersE3 = defined(teamEraRows[3]);
    const mercenariesE1 = defined(teamEraRows[4]);
    const [blitzer, star] = await db
      .insert(positions)
      .values([
        { name: 'Blitzer', isStarPlayer: false },
        { name: 'Griff Oberwald', isStarPlayer: true },
      ])
      .returning();
    const player = (
      teamEraId: number,
      extra: Partial<typeof players.$inferInsert> = {},
    ) => ({
      name: 'Player',
      teamEraId,
      positionId: defined(blitzer).id,
      ...extra,
    });
    await db.insert(players).values([
      // Reavers, era 1: three counted players of every status, plus a
      // journeyman and a star player that must not count.
      player(reaversE1.id, { status: 'active' }),
      player(reaversE1.id, { status: 'dead' }),
      player(reaversE1.id, { status: 'retired' }),
      player(reaversE1.id, { isJourneyman: true }),
      player(reaversE1.id, { positionId: defined(star).id }),
      // Reavers, era 2: two more, one with no reported status.
      player(reaversE2.id, { status: 'temporarily_retired' }),
      player(reaversE2.id),
      // Grinders, era 1: four.
      player(grindersE1.id),
      player(grindersE1.id),
      player(grindersE1.id),
      player(grindersE1.id),
      // Wanderers, era 3 in the other league: one.
      player(wanderersE3.id),
      // Mercenaries: only a journeyman and a star player, so no row at all.
      player(mercenariesE1.id, { isJourneyman: true }),
      player(mercenariesE1.id, { positionId: defined(star).id }),
    ]);
    ids = {
      leagueId: defined(league).id,
      era1Id: defined(era1).id,
      era2Id: defined(era2).id,
      reaversId: defined(reavers).id,
      grindersId: defined(grinders).id,
      wanderersId: defined(wanderers).id,
    };

    // Same Test.createTestingModule shape as the unit specs; DB is a real
    // migrated database. The other collaborators are unused by this query.
    const moduleRef = await Test.createTestingModule({
      providers: [
        TeamsStatisticsService,
        { provide: DB, useValue: db },
        {
          provide: FoulsSufferedCountsService,
          useValue: mock<FoulsSufferedCountsService>(),
        },
        {
          provide: MatchEventCountsService,
          useValue: mock<MatchEventCountsService>(),
        },
        {
          provide: MatchOutcomeCountsService,
          useValue: mock<MatchOutcomeCountsService>(),
        },
        {
          provide: PlayersQueriesService,
          useValue: mock<PlayersQueriesService>(),
        },
        {
          provide: TrophyAwardCountsService,
          useValue: mock<TrophyAwardCountsService>(),
        },
      ],
    }).compile();
    service = moduleRef.get(TeamsStatisticsService);
  });

  it('counts every status across all eras, leaving out journeymen and star players', async () => {
    await expect(
      service.countPlayersByTeam(FACT_SCOPE_ALL_TIME, 10),
    ).resolves.toEqual([
      { teamId: ids.reaversId, name: 'Reavers', count: 5 },
      { teamId: ids.grindersId, name: 'Grinders', count: 4 },
      { teamId: ids.wanderersId, name: 'Wanderers', count: 1 },
    ]);
  });

  it('scopes to a league', async () => {
    await expect(
      service.countPlayersByTeam({ leagueId: ids.leagueId }, 10),
    ).resolves.toEqual([
      { teamId: ids.reaversId, name: 'Reavers', count: 5 },
      { teamId: ids.grindersId, name: 'Grinders', count: 4 },
    ]);
  });

  it('scopes to an era', async () => {
    await expect(
      service.countPlayersByTeam({ eraId: ids.era1Id }, 10),
    ).resolves.toEqual([
      { teamId: ids.grindersId, name: 'Grinders', count: 4 },
      { teamId: ids.reaversId, name: 'Reavers', count: 3 },
    ]);
    await expect(
      service.countPlayersByTeam({ eraId: ids.era2Id }, 10),
    ).resolves.toEqual([{ teamId: ids.reaversId, name: 'Reavers', count: 2 }]);
  });

  it('applies the limit after ordering by count', async () => {
    await expect(
      service.countPlayersByTeam(FACT_SCOPE_ALL_TIME, 1),
    ).resolves.toEqual([{ teamId: ids.reaversId, name: 'Reavers', count: 5 }]);
  });
});
