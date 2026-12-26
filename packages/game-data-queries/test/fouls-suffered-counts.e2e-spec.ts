import 'reflect-metadata';

import type { Db } from '@blood-bowl-tracker/db';
import {
  DB,
  eq,
  isPlayed,
  matches,
  matchEvents,
  matchTeams,
  players,
  positions,
} from '@blood-bowl-tracker/db';
import {
  closeTestDb,
  resetGameDataTables,
} from '@blood-bowl-tracker/db/test-helpers';
import {
  FACT_SCOPE_ALL_TIME,
  MatchScopeFilterService,
} from '@blood-bowl-tracker/game-data';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { FoulsSufferedCountsService } from '../src/shared/fouls-suffered-counts.service';
import { connectTestDb, insertOne } from './e2e-database';
import type { LeagueFixture, SideEvent } from './match-fixtures';
import {
  joinEra,
  planMatch,
  playMatches,
  seedCoach,
  seedLeague,
  seedTeam,
} from './match-fixtures';

const HARMLESS_FOUL: SideEvent = { actionType: 'foul' };

describe('FoulsSufferedCountsService (real Postgres)', () => {
  let db: Db;
  let service: FoulsSufferedCountsService;
  let league: LeagueFixture;
  let orcsTeamId: number;
  let reaversTeamId: number;
  /** Team era ids in `league`'s era. Alice coaches Reavers and Grinders. */
  let reavers: number;
  let orcs: number;
  let grinders: number;
  let wanderers: number;

  beforeAll(async () => {
    db = await connectTestDb();
  });

  afterAll(async () => {
    await closeTestDb(db);
  });

  beforeEach(async () => {
    await resetGameDataTables(db);
    league = await seedLeague(db, 'One');
    const alice = await seedCoach(db, 'Alice');
    reaversTeamId = await seedTeam(db, 'Reavers', alice);
    orcsTeamId = await seedTeam(db, 'Orcs');
    reavers = await joinEra(db, reaversTeamId, league.eraId);
    orcs = await joinEra(db, orcsTeamId, league.eraId);
    grinders = await joinEra(
      db,
      await seedTeam(db, 'Grinders', alice),
      league.eraId,
    );
    wanderers = await joinEra(
      db,
      await seedTeam(db, 'Wanderers'),
      league.eraId,
    );
    // Same Test.createTestingModule shape as the unit specs; DB is a real
    // migrated database instead of mockDb(), which is the point of an e2e spec.
    const moduleRef = await Test.createTestingModule({
      providers: [
        FoulsSufferedCountsService,
        MatchScopeFilterService,
        { provide: DB, useValue: db },
      ],
    }).compile();
    service = moduleRef.get(FoulsSufferedCountsService);
  });

  async function seedPlayer(teamEraId: number): Promise<number> {
    const position = await insertOne(
      db
        .insert(positions)
        .values({ name: 'Lineman', isStarPlayer: false })
        .returning(),
    );
    const player = await insertOne(
      db
        .insert(players)
        .values({ name: 'Victim', teamEraId, positionId: position.id })
        .returning(),
    );
    return player.id;
  }

  /** One match in which Reavers record `events`, against the given opponents. */
  function reaversPlay(
    events: SideEvent[],
    opponents: number[],
  ): Promise<void> {
    return playMatches(db, {
      count: 1,
      competitionId: league.competitionId,
      sides: [
        { teamEraId: reavers, score: 0, events },
        ...opponents.map((teamEraId) => ({ teamEraId, score: 0 })),
      ],
    });
  }

  async function countsByTeam(
    scope = FACT_SCOPE_ALL_TIME,
  ): Promise<[string, number][]> {
    const rows = await service.countByTeam(scope, 10);
    return rows.map((row) => [row.name, row.count]);
  }

  it('counts a harmless foul in a two-team match for the team that did not commit it', async () => {
    await reaversPlay([HARMLESS_FOUL], [orcs]);
    await expect(service.countByTeam(FACT_SCOPE_ALL_TIME, 10)).resolves.toEqual(
      [{ teamId: orcsTeamId, name: 'Orcs', count: 1 }],
    );
  });

  it('counts an injuring foul once, for the recorded victim team', async () => {
    await reaversPlay(
      [
        {
          actionType: 'foul',
          consequenceType: 'badly_hurt',
          victimSide: 1,
          victimPlayerId: await seedPlayer(orcs),
        },
      ],
      [orcs],
    );
    expect(await countsByTeam()).toEqual([['Orcs', 1]]);
  });

  it('counts only the fouls with a recorded victim when more than two teams play', async () => {
    await reaversPlay(
      [
        HARMLESS_FOUL,
        { actionType: 'foul', consequenceType: 'badly_hurt', victimSide: 2 },
      ],
      [orcs, grinders, wanderers],
    );
    expect(await countsByTeam()).toEqual([['Grinders', 1]]);
  });

  it("counts a victim recorded only as a player for that player's team", async () => {
    await reaversPlay(
      [{ actionType: 'foul', victimPlayerId: await seedPlayer(wanderers) }],
      [orcs, grinders, wanderers],
    );
    expect(await countsByTeam()).toEqual([['Wanderers', 1]]);
  });

  it("counts the recorded suffering team over the victim player's team", async () => {
    await reaversPlay(
      [
        {
          actionType: 'foul',
          consequenceType: 'badly_hurt',
          victimSide: 1,
          victimPlayerId: await seedPlayer(grinders),
        },
      ],
      [orcs, grinders],
    );
    expect(await countsByTeam()).toEqual([['Orcs', 1]]);
  });

  it('does not fall back to the other side when the recorded victim player is in neither team', async () => {
    await reaversPlay(
      [{ actionType: 'foul', victimPlayerId: await seedPlayer(wanderers) }],
      [orcs],
    );
    expect(await countsByTeam()).toEqual([]);
  });

  it('does not count a foul with neither side recorded', async () => {
    await reaversPlay([], [orcs]);
    const [match] = await db
      .select({ id: matches.id })
      .from(matches)
      .where(isPlayed(matches));
    await db
      .insert(matchEvents)
      .values({ matchId: defined(match).id, actionType: 'foul' });
    expect(await countsByTeam()).toEqual([]);
  });

  it('does not count events that are not fouls', async () => {
    await reaversPlay(
      [
        {
          actionType: 'badly_hurt',
          consequenceType: 'badly_hurt',
          victimSide: 1,
        },
      ],
      [orcs],
    );
    expect(await countsByTeam()).toEqual([]);
  });

  it('does not count a foul recorded on an unplayed match', async () => {
    const matchId = await planMatch(db, {
      competitionId: league.competitionId,
      teamEraIds: [reavers, orcs],
    });
    const [side] = await db
      .select({ id: matchTeams.id })
      .from(matchTeams)
      .where(eq(matchTeams.matchId, matchId));
    await db.insert(matchEvents).values({
      matchId,
      actionType: 'foul',
      actingMatchTeamId: defined(side).id,
    });
    expect(await countsByTeam()).toEqual([]);
  });

  it('narrows to each scope', async () => {
    await reaversPlay([HARMLESS_FOUL], [orcs]);
    await playMatches(db, {
      count: 1,
      competitionId: league.competitionId,
      category: 'season_final',
      sides: [
        {
          teamEraId: reavers,
          score: 0,
          events: [HARMLESS_FOUL, HARMLESS_FOUL],
        },
        { teamEraId: orcs, score: 0 },
      ],
    });
    const other = await seedLeague(db, 'Two');
    await playMatches(db, {
      count: 4,
      competitionId: other.competitionId,
      sides: [
        {
          teamEraId: await joinEra(db, reaversTeamId, other.eraId),
          score: 0,
          events: [HARMLESS_FOUL],
        },
        { teamEraId: await joinEra(db, orcsTeamId, other.eraId), score: 0 },
      ],
    });

    expect(await countsByTeam()).toEqual([['Orcs', 7]]);
    expect(await countsByTeam({ leagueId: league.leagueId })).toEqual([
      ['Orcs', 3],
    ]);
    expect(await countsByTeam({ eraId: other.eraId })).toEqual([['Orcs', 4]]);
    expect(await countsByTeam({ competitionId: league.competitionId })).toEqual(
      [['Orcs', 3]],
    );
    expect(await countsByTeam({ category: 'season_final' })).toEqual([
      ['Orcs', 2],
    ]);
  });

  describe('countByCoach', () => {
    beforeEach(async () => {
      // Orcs foul Reavers twice and Grinders once; Reavers foul Orcs once.
      await playMatches(db, {
        count: 1,
        competitionId: league.competitionId,
        sides: [
          {
            teamEraId: orcs,
            score: 0,
            events: [HARMLESS_FOUL, HARMLESS_FOUL],
          },
          { teamEraId: reavers, score: 0, events: [HARMLESS_FOUL] },
        ],
      });
      await playMatches(db, {
        count: 1,
        competitionId: league.competitionId,
        category: 'season_final',
        sides: [
          { teamEraId: orcs, score: 0, events: [HARMLESS_FOUL] },
          { teamEraId: grinders, score: 0 },
        ],
      });
    });

    async function countsByCoach(
      scope = FACT_SCOPE_ALL_TIME,
      limit = 10,
    ): Promise<[string, number][]> {
      const rows = await service.countByCoach(scope, limit);
      return rows.map((row) => [row.name, row.count]);
    }

    it('sums over every team of the coach, most first', async () => {
      expect(await countsByCoach()).toEqual([
        ['Alice', 3],
        ['Orcs Coach', 1],
      ]);
    });

    it('applies the scope, and the limit after ordering', async () => {
      expect(await countsByCoach({ category: 'season_final' })).toEqual([
        ['Alice', 1],
      ]);
      expect(await countsByCoach(FACT_SCOPE_ALL_TIME, 1)).toEqual([
        ['Alice', 3],
      ]);
    });
  });
});
