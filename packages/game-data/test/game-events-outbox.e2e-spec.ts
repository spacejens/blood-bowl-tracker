import type { Db } from '@blood-bowl-tracker/db';
import {
  competitionGroups,
  competitions,
  DB,
  eq,
  eras,
  externalSystems,
  gameEvents,
  matches,
  matchTeams,
  playerExternalIds,
  players,
} from '@blood-bowl-tracker/db';
import {
  closeTestDb,
  resetGameDataTables,
} from '@blood-bowl-tracker/db/test-helpers';
import {
  GameEventOriginContextService,
  MissingGameEventOriginError,
} from '@blood-bowl-tracker/game-events';
import { defined } from '@blood-bowl-tracker/test-support';
import type { DynamicModule } from '@nestjs/common';
import { Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { EraEndEventsService } from '../src/eras/era-end-events.service';
import { ErasModule } from '../src/eras/eras.module';
import { MatchEventsModule } from '../src/match-events/match-events.module';
import { MatchEventsService } from '../src/match-events/match-events.service';
import { PlayersModule } from '../src/players/players.module';
import { PlayersService } from '../src/players/players.service';
import { connectTestDb, insertOne } from './e2e-database';
import type { LonerPlayerSeed } from './loner-player.test-helpers';
import { seedLonerPlayer } from './loner-player.test-helpers';

/** Supplies `DB` globally, as the host app's `DbModule` does. */
class TestDbModule {}
Module({})(TestDbModule);

function globalDb(db: Db): DynamicModule {
  return {
    module: TestDbModule,
    global: true,
    providers: [{ provide: DB, useValue: db }],
    exports: [DB],
  };
}

describe('Game event outbox transaction semantics (real Postgres)', () => {
  let db: Db;
  let playersService: PlayersService;
  let matchEventsService: MatchEventsService;
  let eraEnds: EraEndEventsService;
  let originContext: GameEventOriginContextService;
  let seed: LonerPlayerSeed;
  let externalSystemId: number;
  let teamEraId: number;
  let positionId: number;
  let eraId: number;
  let leagueId: number;

  beforeAll(async () => {
    db = await connectTestDb();
  });

  afterAll(async () => {
    await closeTestDb(db);
  });

  beforeEach(async () => {
    await resetGameDataTables(db);
    seed = await seedLonerPlayer(db);
    const player = defined(
      (await db.select().from(players).where(eq(players.id, seed.playerId)))[0],
    );
    teamEraId = player.teamEraId;
    positionId = player.positionId;
    const era = defined((await db.select().from(eras))[0]);
    eraId = era.id;
    leagueId = era.leagueId;
    const system = await insertOne(
      db
        .insert(externalSystems)
        .values({ name: 'tourplay.net', category: 'imported_data_source' })
        .returning(),
    );
    externalSystemId = system.id;
    const moduleRef = await Test.createTestingModule({
      imports: [globalDb(db), PlayersModule, MatchEventsModule, ErasModule],
    }).compile();
    playersService = moduleRef.get(PlayersService, { strict: false });
    matchEventsService = moduleRef.get(MatchEventsService, { strict: false });
    eraEnds = moduleRef.get(EraEndEventsService, { strict: false });
    originContext = moduleRef.get(GameEventOriginContextService, {
      strict: false,
    });
  });

  const tpImport = <T>(work: () => Promise<T>): Promise<T> =>
    originContext.run('tp-import', work);

  async function addPlayer(
    name: string,
    externalId: string,
    status: 'active' | 'retired' | null,
  ): Promise<number> {
    const player = await insertOne(
      db
        .insert(players)
        .values({ name, teamEraId, positionId, status })
        .returning(),
    );
    await db.insert(playerExternalIds).values({
      playerId: player.id,
      externalSystemId,
      externalId,
    });
    return player.id;
  }

  const events = () => db.select().from(gameEvents).orderBy(gameEvents.id);

  const statusOf = async (playerId: number) =>
    defined(
      (await db.select().from(players).where(eq(players.id, playerId)))[0],
    ).status;

  describe('player status changes', () => {
    let playerId: number;

    beforeEach(async () => {
      playerId = await addPlayer('Griff', '1', 'active');
    });

    const upsertDead = () =>
      playersService.upsert({
        name: 'Griff',
        teamEraId,
        positionId,
        status: 'dead',
        externalIds: [{ externalSystemId, externalId: '1' }],
      });

    it('commits one event with the status change', async () => {
      await tpImport(upsertDead);

      expect(await events()).toEqual([
        expect.objectContaining({
          type: 'player_status_changed',
          origin: 'tp-import',
          schemaVersion: 1,
          payload: { playerId, from: 'active', to: 'dead' },
        }),
      ]);
      expect(await statusOf(playerId)).toBe('dead');
    });

    it('adds no event when the same upsert is repeated', async () => {
      await tpImport(upsertDead);
      await tpImport(upsertDead);

      expect(await events()).toHaveLength(1);
    });

    it('rolls the status change back when no origin is set', async () => {
      await expect(upsertDead()).rejects.toBeInstanceOf(
        MissingGameEventOriginError,
      );

      expect(await statusOf(playerId)).toBe('active');
      expect(await events()).toEqual([]);
    });
  });

  it('writes one player_killed event for a death, and none when it is re-upserted unchanged', async () => {
    const killerId = await addPlayer('Killer', '10', 'active');
    const victimId = await addPlayer('Victim', '11', 'active');
    const group = await insertOne(
      db
        .insert(competitionGroups)
        .values({ name: 'Cups', leagueId, namePattern: '^Cup' })
        .returning(),
    );
    const competition = await insertOne(
      db
        .insert(competitions)
        .values({
          name: 'Cup 1',
          type: 'cup',
          eraId,
          competitionGroupId: group.id,
          startDate: '2020-01-01',
        })
        .returning(),
    );
    const match = await insertOne(
      db
        .insert(matches)
        .values({
          competitionId: competition.id,
          playedAt: new Date('2020-01-02'),
          name: 'Match',
          category: 'normal',
        })
        .returning(),
    );
    await db.insert(matchTeams).values({ matchId: match.id, teamEraId });
    const death = () =>
      matchEventsService.upsert({
        matchId: match.id,
        actingTeamEraId: teamEraId,
        actingPlayerId: killerId,
        consequencePlayerId: victimId,
        actionType: 'death',
        consequenceType: 'death',
        externalIds: [{ externalSystemId, externalId: 'event-1' }],
      });

    await tpImport(death);

    expect(await events()).toEqual([
      expect.objectContaining({
        type: 'player_killed',
        origin: 'tp-import',
        payload: {
          playerId: victimId,
          matchId: match.id,
          killerPlayerId: killerId,
          killerTeamEraId: teamEraId,
        },
      }),
    ]);

    await tpImport(death);

    expect(await events()).toHaveLength(1);
  });

  it('writes one player_killed event when a stored death gains its victim, and none when repeated', async () => {
    const killerId = await addPlayer('Killer', '12', 'active');
    const victimId = await addPlayer('Victim', '13', 'active');
    const group = await insertOne(
      db
        .insert(competitionGroups)
        .values({ name: 'Cups', leagueId, namePattern: '^Cup' })
        .returning(),
    );
    const competition = await insertOne(
      db
        .insert(competitions)
        .values({
          name: 'Cup 2',
          type: 'cup',
          eraId,
          competitionGroupId: group.id,
          startDate: '2020-01-01',
        })
        .returning(),
    );
    const match = await insertOne(
      db
        .insert(matches)
        .values({
          competitionId: competition.id,
          playedAt: new Date('2020-01-02'),
          name: 'Match',
          category: 'normal',
        })
        .returning(),
    );
    await db.insert(matchTeams).values({ matchId: match.id, teamEraId });
    const externalIds = [{ externalSystemId, externalId: 'event-2' }];

    await tpImport(() =>
      matchEventsService.upsert({
        matchId: match.id,
        actingTeamEraId: teamEraId,
        actingPlayerId: killerId,
        actionType: 'death',
        consequenceType: 'death',
        externalIds,
      }),
    );
    expect(await events()).toEqual([]);

    const victimOnly = () =>
      matchEventsService.upsert({
        matchId: match.id,
        consequencePlayerId: victimId,
        externalIds,
      });
    await tpImport(victimOnly);

    expect(await events()).toEqual([
      expect.objectContaining({
        type: 'player_killed',
        payload: {
          playerId: victimId,
          matchId: match.id,
          killerPlayerId: killerId,
          killerTeamEraId: teamEraId,
        },
      }),
    ]);

    await tpImport(victimOnly);

    expect(await events()).toHaveLength(1);
  });

  it('writes one player_killed event when a stored death gains its killer, and none when repeated', async () => {
    const killerId = await addPlayer('Killer', '14', 'active');
    const victimId = await addPlayer('Victim', '15', 'active');
    const group = await insertOne(
      db
        .insert(competitionGroups)
        .values({ name: 'Cups', leagueId, namePattern: '^Cup' })
        .returning(),
    );
    const competition = await insertOne(
      db
        .insert(competitions)
        .values({
          name: 'Cup 3',
          type: 'cup',
          eraId,
          competitionGroupId: group.id,
          startDate: '2020-01-01',
        })
        .returning(),
    );
    const match = await insertOne(
      db
        .insert(matches)
        .values({
          competitionId: competition.id,
          playedAt: new Date('2020-01-02'),
          name: 'Match',
          category: 'normal',
        })
        .returning(),
    );
    await db.insert(matchTeams).values({ matchId: match.id, teamEraId });
    const deathIds = [{ externalSystemId, externalId: 'event-3' }];
    const touchdownIds = [{ externalSystemId, externalId: 'event-4' }];

    await tpImport(() =>
      matchEventsService.upsert({
        matchId: match.id,
        consequencePlayerId: victimId,
        actionType: 'death',
        consequenceType: 'death',
        externalIds: deathIds,
      }),
    );
    expect(await events()).toHaveLength(1);

    const killerOnly = () =>
      matchEventsService.upsert({
        matchId: match.id,
        actingTeamEraId: teamEraId,
        actingPlayerId: killerId,
        externalIds: deathIds,
      });
    await tpImport(killerOnly);

    const rows = await events();
    expect(rows).toHaveLength(2);
    expect(rows[1]).toEqual(
      expect.objectContaining({
        type: 'player_killed',
        payload: {
          playerId: victimId,
          matchId: match.id,
          killerPlayerId: killerId,
          killerTeamEraId: teamEraId,
        },
      }),
    );

    await tpImport(killerOnly);
    await tpImport(() =>
      matchEventsService.upsert({
        matchId: match.id,
        actingTeamEraId: teamEraId,
        actingPlayerId: killerId,
        actionType: 'touchdown',
        externalIds: touchdownIds,
      }),
    );

    expect(await events()).toHaveLength(2);
  });

  it('writes one event per newly retired player and none for an already retired one', async () => {
    const activeId = await addPlayer('Active', '20', 'active');
    const unknownId = await addPlayer('Unknown', '21', null);
    await addPlayer('Retired', '22', 'retired');

    await tpImport(() =>
      playersService.retireAbsentExternalPlayers({
        teamEraId,
        externalSystemId,
        presentExternalIds: [],
      }),
    );

    const rows = await events();
    expect(rows.map((row) => row.payload)).toEqual(
      expect.arrayContaining([
        { playerId: activeId, from: 'active', to: 'retired' },
        { playerId: unknownId, from: null, to: 'retired' },
      ]),
    );
    expect(rows).toHaveLength(2);
  });

  it('publishes one era_ended per ended era across repeated runs', async () => {
    await db
      .update(eras)
      .set({ endDate: '2026-12-31' })
      .where(eq(eras.id, eraId));

    const first = await originContext.run('clock', () =>
      eraEnds.publishEndedEras('2027-01-01'),
    );
    const second = await originContext.run('clock', () =>
      eraEnds.publishEndedEras('2027-01-01'),
    );

    expect([first, second]).toEqual([1, 0]);
    expect(await events()).toEqual([
      expect.objectContaining({
        type: 'era_ended',
        origin: 'clock',
        payload: { eraId },
      }),
    ]);
  });

  it('publishes one era_ended when two runs race, and records it on the era', async () => {
    await db
      .update(eras)
      .set({ endDate: '2026-12-31' })
      .where(eq(eras.id, eraId));

    const counts = await originContext.run('clock', () =>
      Promise.all([
        eraEnds.publishEndedEras('2027-01-01'),
        eraEnds.publishEndedEras('2027-01-01'),
      ]),
    );

    expect(counts.sort()).toEqual([0, 1]);
    expect(await events()).toHaveLength(1);
    const era = defined(
      (await db.select().from(eras).where(eq(eras.id, eraId)))[0],
    );
    expect(era.endEventPublished).toBe(true);
  });

  it('leaves the era unflagged when its event cannot be published', async () => {
    await db
      .update(eras)
      .set({ endDate: '2026-12-31' })
      .where(eq(eras.id, eraId));

    await expect(eraEnds.publishEndedEras('2027-01-01')).rejects.toThrow(
      MissingGameEventOriginError,
    );

    const era = defined(
      (await db.select().from(eras).where(eq(eras.id, eraId)))[0],
    );
    expect(era.endEventPublished).toBe(false);
    expect(await events()).toEqual([]);
  });
});
