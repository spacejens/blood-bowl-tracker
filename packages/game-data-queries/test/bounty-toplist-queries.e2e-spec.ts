import 'reflect-metadata';

import type { Db } from '@blood-bowl-tracker/db';
import {
  bounties,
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
import { Test } from '@nestjs/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { BountyToplistQueriesService } from '../src/bounties/bounty-toplist-queries.service';
import { connectTestDb } from './e2e-database';

const SETTLED = new Date('2020-06-01T00:00:00Z');

describe('BountyToplistQueriesService (real Postgres)', () => {
  let db: Db;
  let queries: BountyToplistQueriesService;
  let ids: {
    leagueId: number;
    era1Id: number;
    aliceId: number;
    bobId: number;
    reaversId: number;
    grindersId: number;
    hammersId: number;
    griffId: number;
    zugId: number;
    morgId: number;
  };

  beforeAll(async () => {
    db = await connectTestDb();
  });

  afterAll(async () => {
    await closeTestDb(db);
  });

  beforeEach(async () => {
    await resetGameDataTables(db);
    const [league] = await db
      .insert(leagues)
      .values({ name: 'Test League' })
      .returning();
    const [era1, era2] = await db
      .insert(eras)
      .values([
        { name: 'Era 1', leagueId: league.id, startDate: '2020-01-01' },
        { name: 'Era 2', leagueId: league.id, startDate: '2021-01-01' },
      ])
      .returning();
    const [alice, bob] = await db
      .insert(coaches)
      .values([{ name: 'Alice' }, { name: 'Bob' }])
      .returning();
    const [race] = await db.insert(races).values({ name: 'Human' }).returning();
    const [reavers, grinders, hammers] = await db
      .insert(teams)
      .values([
        { name: 'Reavers', raceId: race.id, coachId: alice.id },
        { name: 'Grinders', raceId: race.id, coachId: bob.id },
        { name: 'Hammers', raceId: race.id, coachId: alice.id },
      ])
      .returning();
    const [reaversE1, grindersE1, grindersE2, hammersE2] = await db
      .insert(teamEras)
      .values([
        { teamId: reavers.id, eraId: era1.id },
        { teamId: grinders.id, eraId: era1.id },
        { teamId: grinders.id, eraId: era2.id },
        { teamId: hammers.id, eraId: era2.id },
      ])
      .returning();
    const [position] = await db
      .insert(positions)
      .values({ name: 'Blitzer', isStarPlayer: false })
      .returning();
    const [griff, zug, morg] = await db
      .insert(players)
      .values([
        { name: 'Griff', teamEraId: reaversE1.id, positionId: position.id },
        { name: 'Zug', teamEraId: grindersE1.id, positionId: position.id },
        { name: 'Morg', teamEraId: hammersE2.id, positionId: position.id },
      ])
      .returning();
    await db.insert(bounties).values([
      {
        playerId: griff.id,
        payingTeamEraId: grindersE1.id,
        amount: 50000,
        reason: 'Active',
      },
      {
        playerId: griff.id,
        payingTeamEraId: grindersE1.id,
        amount: 30000,
        reason: 'Claimed',
        outcome: 'claimed',
        settledAt: SETTLED,
        claimingTeamEraId: grindersE1.id,
      },
      {
        playerId: zug.id,
        payingTeamEraId: reaversE1.id,
        amount: 20000,
        reason: 'Retired',
        outcome: 'escaped_retired',
        settledAt: SETTLED,
      },
      {
        playerId: zug.id,
        payingTeamEraId: null,
        amount: 10000,
        reason: 'Mysterious stranger',
        outcome: 'killed',
        settledAt: SETTLED,
      },
      {
        playerId: zug.id,
        payingTeamEraId: reaversE1.id,
        amount: 99000,
        reason: 'Mistake',
        outcome: 'removed',
        settledAt: SETTLED,
      },
      {
        playerId: morg.id,
        payingTeamEraId: grindersE2.id,
        amount: 40000,
        reason: 'Era ended',
        outcome: 'escaped_era_ended',
        settledAt: SETTLED,
      },
    ]);
    ids = {
      leagueId: league.id,
      era1Id: era1.id,
      aliceId: alice.id,
      bobId: bob.id,
      reaversId: reavers.id,
      grindersId: grinders.id,
      hammersId: hammers.id,
      griffId: griff.id,
      zugId: zug.id,
      morgId: morg.id,
    };

    const moduleRef = await Test.createTestingModule({
      providers: [BountyToplistQueriesService, { provide: DB, useValue: db }],
    }).compile();
    queries = moduleRef.get(BountyToplistQueriesService);
  });

  it('totals gold posted per paying team, skipping removed bounties and bounties with no paying team', async () => {
    await expect(
      queries.sumBountiesPostedByTeam(FACT_SCOPE_ALL_TIME, 10),
    ).resolves.toEqual([
      { teamId: ids.grindersId, name: 'Grinders', count: 120000 },
      { teamId: ids.reaversId, name: 'Reavers', count: 20000 },
    ]);
  });

  it('totals gold posted per coach over all their teams', async () => {
    await expect(
      queries.sumBountiesPostedByCoach(FACT_SCOPE_ALL_TIME, 10),
    ).resolves.toEqual([
      { coachId: ids.bobId, name: 'Bob', count: 120000 },
      { coachId: ids.aliceId, name: 'Alice', count: 20000 },
    ]);
  });

  it("totals gold placed per player's team, counting bounties with no paying team", async () => {
    await expect(
      queries.sumBountiesPlacedByTeam(FACT_SCOPE_ALL_TIME, 10),
    ).resolves.toEqual([
      { teamId: ids.reaversId, name: 'Reavers', count: 80000 },
      { teamId: ids.hammersId, name: 'Hammers', count: 40000 },
      { teamId: ids.grindersId, name: 'Grinders', count: 30000 },
    ]);
  });

  it("totals gold placed per coach of the player's team", async () => {
    await expect(
      queries.sumBountiesPlacedByCoach(FACT_SCOPE_ALL_TIME, 10),
    ).resolves.toEqual([
      { coachId: ids.aliceId, name: 'Alice', count: 120000 },
      { coachId: ids.bobId, name: 'Bob', count: 30000 },
    ]);
  });

  it('totals gold claimed per claiming team and coach, never crediting a killed bounty', async () => {
    await expect(
      queries.sumBountiesClaimedByTeam(FACT_SCOPE_ALL_TIME, 10),
    ).resolves.toEqual([
      { teamId: ids.grindersId, name: 'Grinders', count: 30000 },
    ]);
    await expect(
      queries.sumBountiesClaimedByCoach(FACT_SCOPE_ALL_TIME, 10),
    ).resolves.toEqual([{ coachId: ids.bobId, name: 'Bob', count: 30000 }]);
  });

  it("totals gold escaped per player's team and coach", async () => {
    await expect(
      queries.sumBountiesEscapedByTeam(FACT_SCOPE_ALL_TIME, 10),
    ).resolves.toEqual([
      { teamId: ids.hammersId, name: 'Hammers', count: 40000 },
      { teamId: ids.grindersId, name: 'Grinders', count: 20000 },
    ]);
    await expect(
      queries.sumBountiesEscapedByCoach(FACT_SCOPE_ALL_TIME, 10),
    ).resolves.toEqual([
      { coachId: ids.aliceId, name: 'Alice', count: 40000 },
      { coachId: ids.bobId, name: 'Bob', count: 20000 },
    ]);
  });

  it('totals gold placed on and escaped by each player', async () => {
    await expect(
      queries.sumBountiesPlacedByPlayer(FACT_SCOPE_ALL_TIME, 10),
    ).resolves.toEqual([
      { playerId: ids.griffId, name: 'Griff', count: 80000 },
      { playerId: ids.morgId, name: 'Morg', count: 40000 },
      { playerId: ids.zugId, name: 'Zug', count: 30000 },
    ]);
    await expect(
      queries.sumBountiesEscapedByPlayer(FACT_SCOPE_ALL_TIME, 10),
    ).resolves.toEqual([
      { playerId: ids.morgId, name: 'Morg', count: 40000 },
      { playerId: ids.zugId, name: 'Zug', count: 20000 },
    ]);
  });

  it('narrows every total to one era', async () => {
    const scope = { eraId: ids.era1Id };
    await expect(queries.sumBountiesPostedByTeam(scope, 10)).resolves.toEqual([
      { teamId: ids.grindersId, name: 'Grinders', count: 80000 },
      { teamId: ids.reaversId, name: 'Reavers', count: 20000 },
    ]);
    await expect(queries.sumBountiesPlacedByPlayer(scope, 10)).resolves.toEqual(
      [
        { playerId: ids.griffId, name: 'Griff', count: 80000 },
        { playerId: ids.zugId, name: 'Zug', count: 30000 },
      ],
    );
    await expect(
      queries.sumBountiesEscapedByPlayer(scope, 10),
    ).resolves.toEqual([{ playerId: ids.zugId, name: 'Zug', count: 20000 }]);
  });

  it('narrows to a league, finding nothing in another one', async () => {
    await expect(
      queries.sumBountiesPlacedByCoach({ leagueId: ids.leagueId }, 10),
    ).resolves.toHaveLength(2);
    await expect(
      queries.sumBountiesPlacedByCoach({ leagueId: ids.leagueId + 1000 }, 10),
    ).resolves.toEqual([]);
  });

  it('returns at most the requested number of rows', async () => {
    await expect(
      queries.sumBountiesPlacedByTeam(FACT_SCOPE_ALL_TIME, 1),
    ).resolves.toEqual([
      { teamId: ids.reaversId, name: 'Reavers', count: 80000 },
    ]);
  });
});
