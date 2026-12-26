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
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { BountyToplistQueriesService } from '../src/bounties/bounty-toplist-queries.service';
import { connectTestDb, insertOne } from './e2e-database';

const SETTLED = new Date('2020-06-01T00:00:00Z');

describe('BountyToplistQueriesService (real Postgres)', () => {
  let db: Db;
  let queries: BountyToplistQueriesService;
  let ids: {
    leagueId: number;
    league2Id: number;
    era1Id: number;
    era2Id: number;
    aliceId: number;
    bobId: number;
    reaversId: number;
    grindersId: number;
    hammersId: number;
    wanderersId: number;
    griffId: number;
    zugId: number;
    morgId: number;
    skragId: number;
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
    const [alice, bob] = await db
      .insert(coaches)
      .values([{ name: 'Alice' }, { name: 'Bob' }])
      .returning();
    const race = await insertOne(
      db.insert(races).values({ name: 'Human' }).returning(),
    );
    const [reavers, grinders, hammers, wanderers] = await db
      .insert(teams)
      .values([
        { name: 'Reavers', raceId: race.id, coachId: defined(alice).id },
        { name: 'Grinders', raceId: race.id, coachId: defined(bob).id },
        { name: 'Hammers', raceId: race.id, coachId: defined(alice).id },
        { name: 'Wanderers', raceId: race.id, coachId: defined(bob).id },
      ])
      .returning();
    const teamEraRows = await db
      .insert(teamEras)
      .values([
        { teamId: defined(reavers).id, eraId: defined(era1).id },
        { teamId: defined(grinders).id, eraId: defined(era1).id },
        { teamId: defined(grinders).id, eraId: defined(era2).id },
        { teamId: defined(hammers).id, eraId: defined(era2).id },
        { teamId: defined(wanderers).id, eraId: defined(era3).id },
      ])
      .returning();
    const reaversE1 = defined(teamEraRows[0]);
    const grindersE1 = defined(teamEraRows[1]);
    const grindersE2 = defined(teamEraRows[2]);
    const hammersE2 = defined(teamEraRows[3]);
    const wanderersE3 = defined(teamEraRows[4]);
    const position = await insertOne(
      db
        .insert(positions)
        .values({ name: 'Blitzer', isStarPlayer: false })
        .returning(),
    );
    const playerRows = await db
      .insert(players)
      .values([
        { name: 'Griff', teamEraId: reaversE1.id, positionId: position.id },
        { name: 'Zug', teamEraId: grindersE1.id, positionId: position.id },
        { name: 'Morg', teamEraId: hammersE2.id, positionId: position.id },
        { name: 'Skrag', teamEraId: wanderersE3.id, positionId: position.id },
      ])
      .returning();
    const griff = defined(playerRows[0]);
    const zug = defined(playerRows[1]);
    const morg = defined(playerRows[2]);
    const skrag = defined(playerRows[3]);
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
      {
        playerId: morg.id,
        payingTeamEraId: grindersE2.id,
        amount: 25000,
        reason: 'Claimed in era 2',
        outcome: 'claimed',
        settledAt: SETTLED,
        claimingTeamEraId: grindersE2.id,
      },
      // Paid by a team era of another era, or another league, than the
      // player's: these belong to the player's era and league.
      {
        playerId: morg.id,
        payingTeamEraId: reaversE1.id,
        amount: 15000,
        reason: 'Paid across eras',
      },
      {
        playerId: skrag.id,
        payingTeamEraId: reaversE1.id,
        amount: 12000,
        reason: 'Paid across leagues',
      },
    ]);
    ids = {
      leagueId: defined(league).id,
      league2Id: defined(league2).id,
      era1Id: defined(era1).id,
      era2Id: defined(era2).id,
      aliceId: defined(alice).id,
      bobId: defined(bob).id,
      reaversId: defined(reavers).id,
      grindersId: defined(grinders).id,
      hammersId: defined(hammers).id,
      wanderersId: defined(wanderers).id,
      griffId: griff.id,
      zugId: zug.id,
      morgId: morg.id,
      skragId: skrag.id,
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
      { teamId: ids.grindersId, name: 'Grinders', count: 145000 },
      { teamId: ids.reaversId, name: 'Reavers', count: 47000 },
    ]);
  });

  it('totals gold posted per coach over all their teams', async () => {
    await expect(
      queries.sumBountiesPostedByCoach(FACT_SCOPE_ALL_TIME, 10),
    ).resolves.toEqual([
      { coachId: ids.bobId, name: 'Bob', count: 145000 },
      { coachId: ids.aliceId, name: 'Alice', count: 47000 },
    ]);
  });

  it("totals gold placed per player's team, counting bounties with no paying team and breaking a tie by name", async () => {
    await expect(
      queries.sumBountiesPlacedByTeam(FACT_SCOPE_ALL_TIME, 10),
    ).resolves.toEqual([
      { teamId: ids.hammersId, name: 'Hammers', count: 80000 },
      { teamId: ids.reaversId, name: 'Reavers', count: 80000 },
      { teamId: ids.grindersId, name: 'Grinders', count: 30000 },
      { teamId: ids.wanderersId, name: 'Wanderers', count: 12000 },
    ]);
  });

  it("totals gold placed per coach of the player's team", async () => {
    await expect(
      queries.sumBountiesPlacedByCoach(FACT_SCOPE_ALL_TIME, 10),
    ).resolves.toEqual([
      { coachId: ids.aliceId, name: 'Alice', count: 160000 },
      { coachId: ids.bobId, name: 'Bob', count: 42000 },
    ]);
  });

  it('totals gold claimed per claiming team and coach, never crediting a killed bounty', async () => {
    await expect(
      queries.sumBountiesClaimedByTeam(FACT_SCOPE_ALL_TIME, 10),
    ).resolves.toEqual([
      { teamId: ids.grindersId, name: 'Grinders', count: 55000 },
    ]);
    await expect(
      queries.sumBountiesClaimedByCoach(FACT_SCOPE_ALL_TIME, 10),
    ).resolves.toEqual([{ coachId: ids.bobId, name: 'Bob', count: 55000 }]);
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

  it('totals gold placed on and escaped by each player, breaking a tie by name', async () => {
    await expect(
      queries.sumBountiesPlacedByPlayer(FACT_SCOPE_ALL_TIME, 10),
    ).resolves.toEqual([
      { playerId: ids.griffId, name: 'Griff', count: 80000 },
      { playerId: ids.morgId, name: 'Morg', count: 80000 },
      { playerId: ids.zugId, name: 'Zug', count: 30000 },
      { playerId: ids.skragId, name: 'Skrag', count: 12000 },
    ]);
    await expect(
      queries.sumBountiesEscapedByPlayer(FACT_SCOPE_ALL_TIME, 10),
    ).resolves.toEqual([
      { playerId: ids.morgId, name: 'Morg', count: 40000 },
      { playerId: ids.zugId, name: 'Zug', count: 20000 },
    ]);
  });

  it('narrows every total to one era, the era of the player the bounty is on', async () => {
    const scope = { eraId: ids.era1Id };
    await expect(queries.sumBountiesPostedByTeam(scope, 10)).resolves.toEqual([
      { teamId: ids.grindersId, name: 'Grinders', count: 80000 },
      { teamId: ids.reaversId, name: 'Reavers', count: 20000 },
    ]);
    await expect(queries.sumBountiesPostedByCoach(scope, 10)).resolves.toEqual([
      { coachId: ids.bobId, name: 'Bob', count: 80000 },
      { coachId: ids.aliceId, name: 'Alice', count: 20000 },
    ]);
    await expect(queries.sumBountiesClaimedByTeam(scope, 10)).resolves.toEqual([
      { teamId: ids.grindersId, name: 'Grinders', count: 30000 },
    ]);
    await expect(queries.sumBountiesEscapedByTeam(scope, 10)).resolves.toEqual([
      { teamId: ids.grindersId, name: 'Grinders', count: 20000 },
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

  it("credits a bounty paid by a team era of another era to the player's era", async () => {
    const scope = { eraId: ids.era2Id };
    await expect(queries.sumBountiesPostedByTeam(scope, 10)).resolves.toEqual([
      { teamId: ids.grindersId, name: 'Grinders', count: 65000 },
      { teamId: ids.reaversId, name: 'Reavers', count: 15000 },
    ]);
    await expect(queries.sumBountiesPostedByCoach(scope, 10)).resolves.toEqual([
      { coachId: ids.bobId, name: 'Bob', count: 65000 },
      { coachId: ids.aliceId, name: 'Alice', count: 15000 },
    ]);
    await expect(queries.sumBountiesClaimedByTeam(scope, 10)).resolves.toEqual([
      { teamId: ids.grindersId, name: 'Grinders', count: 25000 },
    ]);
    await expect(queries.sumBountiesEscapedByTeam(scope, 10)).resolves.toEqual([
      { teamId: ids.hammersId, name: 'Hammers', count: 40000 },
    ]);
    await expect(queries.sumBountiesPlacedByPlayer(scope, 10)).resolves.toEqual(
      [{ playerId: ids.morgId, name: 'Morg', count: 80000 }],
    );
  });

  it('narrows to the league of the player the bounty is on, finding nothing in an unknown one', async () => {
    await expect(
      queries.sumBountiesPostedByTeam({ leagueId: ids.leagueId }, 10),
    ).resolves.toEqual([
      { teamId: ids.grindersId, name: 'Grinders', count: 145000 },
      { teamId: ids.reaversId, name: 'Reavers', count: 35000 },
    ]);
    await expect(
      queries.sumBountiesPlacedByCoach({ leagueId: ids.leagueId }, 10),
    ).resolves.toEqual([
      { coachId: ids.aliceId, name: 'Alice', count: 160000 },
      { coachId: ids.bobId, name: 'Bob', count: 30000 },
    ]);
    await expect(
      queries.sumBountiesPostedByTeam({ leagueId: ids.league2Id }, 10),
    ).resolves.toEqual([
      { teamId: ids.reaversId, name: 'Reavers', count: 12000 },
    ]);
    await expect(
      queries.sumBountiesPlacedByCoach({ leagueId: ids.league2Id }, 10),
    ).resolves.toEqual([{ coachId: ids.bobId, name: 'Bob', count: 12000 }]);
    await expect(
      queries.sumBountiesPlacedByCoach({ leagueId: ids.leagueId + 1000 }, 10),
    ).resolves.toEqual([]);
  });

  it('returns at most the requested number of rows', async () => {
    await expect(
      queries.sumBountiesPlacedByTeam(FACT_SCOPE_ALL_TIME, 1),
    ).resolves.toEqual([
      { teamId: ids.hammersId, name: 'Hammers', count: 80000 },
    ]);
  });
});
