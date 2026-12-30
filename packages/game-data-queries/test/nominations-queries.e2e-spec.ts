import 'reflect-metadata';

import type { Db } from '@blood-bowl-tracker/db';
import {
  competitionNominations,
  competitions,
  competitionTeams,
  eq,
  eras,
  matches,
  matchEvents,
  nominations,
  players,
  positions,
} from '@blood-bowl-tracker/db';
import {
  closeTestDb,
  resetGameDataTables,
} from '@blood-bowl-tracker/db/test-helpers';
import type {
  NominationStage,
  PlayerStatus,
} from '@blood-bowl-tracker/domain-enums';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { NominationCandidatesService } from '../src/nominations/nomination-candidates.service';
import { NominationsQueriesModule } from '../src/nominations/nominations-queries.module';
import { NominationsQueriesService } from '../src/nominations/nominations-queries.service';
import { makeDbModule } from './db-module';
import { connectTestDb, insertOne } from './e2e-database';
import type { LeagueFixture } from './match-fixtures';
import {
  joinEra,
  planMatch,
  playMatches,
  seedLeague,
  seedTeam,
} from './match-fixtures';

/** Eligibility, the matches offered, and who may remove what, on real rows. */

const HOUR_MS = 60 * 60 * 1000;

describe('nominations queries (real Postgres)', () => {
  let db: Db;
  let candidates: NominationCandidatesService;
  let queries: NominationsQueriesService;
  let league: LeagueFixture;
  let reaversId: number;
  let gougersId: number;
  let positionId: number;
  let starPositionId: number;

  beforeAll(async () => {
    db = await connectTestDb();
    const moduleRef = await Test.createTestingModule({
      imports: [makeDbModule(db), NominationsQueriesModule],
    }).compile();
    candidates = moduleRef.get(NominationCandidatesService);
    queries = moduleRef.get(NominationsQueriesService);
  });

  beforeEach(async () => {
    await resetGameDataTables(db);
    league = await seedLeague(db, 'A');
    reaversId = await joinEra(db, await seedTeam(db, 'Reavers'), league.eraId);
    gougersId = await joinEra(db, await seedTeam(db, 'Gougers'), league.eraId);
    positionId = await addPosition('Blitzer', false);
    starPositionId = await addPosition('Star', true);
  });

  afterAll(async () => {
    await closeTestDb(db);
  });

  async function addPosition(
    name: string,
    isStarPlayer: boolean,
  ): Promise<number> {
    const position = await insertOne(
      db.insert(positions).values({ name, isStarPlayer }).returning(),
    );
    return position.id;
  }

  async function addPlayer(
    name: string,
    overrides: {
      teamEraId?: number;
      positionId?: number;
      status?: PlayerStatus | null;
    } = {},
  ): Promise<number> {
    const player = await insertOne(
      db
        .insert(players)
        .values({
          name,
          teamEraId: reaversId,
          positionId,
          status: 'active',
          ...overrides,
        })
        .returning(),
    );
    return player.id;
  }

  const register = (teamEraId: number) =>
    db
      .insert(competitionTeams)
      .values({ competitionId: league.competitionId, teamEraId });

  const play = (count = 1) =>
    playMatches(db, {
      count,
      competitionId: league.competitionId,
      sides: [
        { teamEraId: reaversId, score: 1 },
        { teamEraId: gougersId, score: 0 },
      ],
    });

  /** Moves the competition to `stage`; `graceHours` counts from now. */
  async function setStage(
    stage: NominationStage,
    graceHours = 1,
  ): Promise<void> {
    const values = {
      stage,
      graceEndsAt:
        stage === 'open' ? null : new Date(Date.now() + graceHours * HOUR_MS),
    };
    const updated = await db
      .update(competitionNominations)
      .set(values)
      .returning();
    if (updated.length === 0) {
      await db
        .insert(competitionNominations)
        .values({ competitionId: league.competitionId, ...values });
    }
  }

  async function eligible(prefix = ''): Promise<string[]> {
    const rows = await candidates.searchEligiblePlayers({
      competitionId: league.competitionId,
      prefix,
      limit: 25,
    });
    return rows.map((row) => row.name);
  }

  it.each<[NominationStage, number | undefined, number]>([
    ['open', undefined, 1],
    ['grace', 1, 1],
    ['grace', -1, 0],
    ['voting', -1, 0],
  ])(
    'a competition in %s (grace ends in %s h) is listed %s times',
    async (stage, graceHours, count) => {
      await setStage(stage, graceHours);

      await expect(candidates.listOpenCompetitions()).resolves.toHaveLength(
        count,
      );
    },
  );

  it('accepts the available players of registered teams only', async () => {
    await register(reaversId);
    await addPlayer('Active');
    await addPlayer('Resting', { status: 'temporarily_retired' });
    await addPlayer('Unknown', { status: null });
    await addPlayer('Dead', { status: 'dead' });
    await addPlayer('Retired', { status: 'retired' });
    await addPlayer('Star', { positionId: starPositionId });
    await addPlayer('Unregistered', { teamEraId: gougersId });

    await expect(eligible()).resolves.toEqual(['Active', 'Resting', 'Unknown']);
    await expect(eligible('re')).resolves.toEqual(['Resting']);
  });

  it('accepts a dead player with an event in a match, but never a star', async () => {
    const acting = await addPlayer('Acting', { status: 'retired' });
    const killed = await addPlayer('Killed', { status: 'dead' });
    const star = await addPlayer('Star', { positionId: starPositionId });
    const idle = await addPlayer('Idle', { status: 'dead' });
    await play();
    const match = defined((await db.select().from(matches))[0]);
    await db.insert(matchEvents).values([
      { matchId: match.id, actingPlayerId: acting, actionType: 'touchdown' },
      {
        matchId: match.id,
        consequencePlayerId: killed,
        consequenceType: 'death',
      },
      { matchId: match.id, actingPlayerId: star, actionType: 'touchdown' },
    ]);

    await expect(eligible()).resolves.toEqual(['Acting', 'Killed']);
    await expect(
      candidates.findEligiblePlayer(league.competitionId, killed),
    ).resolves.toEqual({ id: killed, name: 'Killed' });
    await expect(
      candidates.findEligiblePlayer(league.competitionId, idle),
    ).resolves.toBeUndefined();
  });

  it("offers only the played matches of the player's team, newest first", async () => {
    const playerId = await addPlayer('Griff');
    const outsider = await joinEra(
      db,
      await seedTeam(db, 'Outsiders'),
      league.eraId,
    );
    await play(2);
    await planMatch(db, {
      competitionId: league.competitionId,
      teamEraIds: [reaversId, gougersId],
    });
    await playMatches(db, {
      count: 1,
      competitionId: league.competitionId,
      sides: [
        { teamEraId: outsider, score: 0 },
        { teamEraId: gougersId, score: 0 },
      ],
    });

    await expect(
      candidates.findPlayerMatches(league.competitionId, playerId),
    ).resolves.toEqual([
      {
        id: expect.any(Number) as unknown,
        name: 'Match 2',
        playedAt: new Date(Date.UTC(2020, 2, 2, 12)),
        teamNames: ['Reavers', 'Gougers'],
      },
      {
        id: expect.any(Number) as unknown,
        name: 'Match 1',
        playedAt: new Date(Date.UTC(2020, 2, 1, 12)),
        teamNames: ['Reavers', 'Gougers'],
      },
    ]);
  });

  it('offers no match played after the one the player died in', async () => {
    const playerId = await addPlayer('Griff', { status: 'dead' });
    await play(3);
    const second = defined(
      (await db.select().from(matches).where(eq(matches.name, 'Match 2')))[0],
    );
    await db.insert(matchEvents).values({
      matchId: second.id,
      consequencePlayerId: playerId,
      consequenceType: 'death',
    });

    const offered = await candidates.findPlayerMatches(
      league.competitionId,
      playerId,
    );

    expect(offered.map((match) => match.name)).toEqual(['Match 2', 'Match 1']);
  });

  /** Another competition of the same group. */
  async function otherCompetition(
    overrides: Partial<typeof competitions.$inferInsert> = {},
  ): Promise<number> {
    const current = defined((await db.select().from(competitions))[0]);
    const competition = await insertOne(
      db
        .insert(competitions)
        .values({
          name: 'Season A 2',
          type: 'season',
          eraId: league.eraId,
          competitionGroupId: current.competitionGroupId,
          startDate: '2020-03-01',
          ...overrides,
        })
        .returning(),
    );
    return competition.id;
  }

  it('ignores events and registrations of another competition', async () => {
    const competitionId = await otherCompetition();
    const scorer = await addPlayer('Scorer', { status: 'dead' });
    await addPlayer('Registered');
    await db
      .insert(competitionTeams)
      .values({ competitionId, teamEraId: reaversId });
    await playMatches(db, {
      count: 1,
      competitionId,
      sides: [
        { teamEraId: reaversId, score: 1 },
        { teamEraId: gougersId, score: 0 },
      ],
    });
    const match = defined((await db.select().from(matches))[0]);
    await db.insert(matchEvents).values({
      matchId: match.id,
      actingPlayerId: scorer,
      actionType: 'touchdown',
    });

    await expect(eligible()).resolves.toEqual([]);
    await expect(
      candidates.findPlayerMatches(league.competitionId, scorer),
    ).resolves.toEqual([]);
    await expect(
      candidates.findPlayerMatches(competitionId, scorer),
    ).resolves.toHaveLength(1);
  });

  describe('stored nominations', () => {
    let playerId: number;

    beforeEach(async () => {
      playerId = await addPlayer('Griff');
      await setStage('open');
    });

    async function nominate(
      reason: string,
      overrides: Partial<typeof nominations.$inferInsert> = {},
    ): Promise<number> {
      const nomination = await insertOne(
        db
          .insert(nominations)
          .values({
            competitionId: league.competitionId,
            playerId,
            reason,
            nominatorDiscordUserId: '111',
            byBot: false,
            ...overrides,
          })
          .returning(),
      );
      return nomination.id;
    }

    async function removable(
      discordUserId: string,
      isAdmin: boolean,
    ): Promise<string[]> {
      const rows = await queries.searchRemovable({
        prefix: 'gri',
        limit: 25,
        by: { discordUserId, isAdmin },
      });
      return rows.map((row) => row.reason);
    }

    it('lists standing nominations oldest first, with their match', async () => {
      await play();
      const match = defined((await db.select().from(matches))[0]);
      const first = await nominate('first', { matchId: match.id });
      await nominate('removed', { removedAt: new Date() });
      await nominate('second', { byBot: true });

      const listed = await queries.listByCompetition(league.competitionId);

      expect(listed.map((row) => row.reason)).toEqual(['first', 'second']);
      expect(listed[0]).toEqual({
        id: first,
        competitionId: league.competitionId,
        competitionName: 'Season A 1',
        playerId,
        playerName: 'Griff',
        matchId: match.id,
        matchName: 'Match 1',
        matchPlayedAt: match.playedAt,
        reason: 'first',
        nominatorDiscordUserId: '111',
        byBot: false,
      });
      await expect(queries.findById(first)).resolves.toEqual(listed[0]);
    });

    it('shows no match, nor its id, while it is not played', async () => {
      await planMatch(db, {
        competitionId: league.competitionId,
        teamEraIds: [reaversId, gougersId],
      });
      const match = defined((await db.select().from(matches))[0]);
      const id = await nominate('planned', { matchId: match.id });

      await expect(queries.findById(id)).resolves.toMatchObject({
        matchId: null,
        matchName: null,
        matchPlayedAt: null,
      });
    });

    it('offers a nominator their own only while nominations are taken', async () => {
      await nominate('mine');
      await nominate('theirs', { nominatorDiscordUserId: '222' });

      await expect(removable('111', false)).resolves.toEqual(['mine']);
      await setStage('voting');
      await expect(removable('111', false)).resolves.toEqual([]);
    });

    it("offers an admin everyone's until the trophy is awarded", async () => {
      await nominate('mine');
      await nominate('by the bot', {
        nominatorDiscordUserId: '999',
        byBot: true,
      });
      await setStage('revote');

      await expect(removable('333', true)).resolves.toEqual([
        'by the bot',
        'mine',
      ]);
      await setStage('awarded');
      await expect(removable('333', true)).resolves.toEqual([]);
    });

    it('searches competitions by their standing nominations', async () => {
      await setStage('awarded');
      const id = await nominate('mine');

      await expect(queries.searchCompetitions('season', 25)).resolves.toEqual([
        {
          id: league.competitionId,
          name: 'Season A 1',
          leagueName: 'League A',
          startDate: '2020-02-01',
          endDate: null,
        },
      ]);
      await expect(queries.searchCompetitions('other', 25)).resolves.toEqual(
        [],
      );
      await db
        .update(nominations)
        .set({ removedAt: new Date() })
        .where(eq(nominations.id, id));
      await expect(queries.searchCompetitions('', 25)).resolves.toEqual([]);
    });

    it('counts standing nominations by users and by the bot in each scope', async () => {
      const sameEra = await otherCompetition();
      const laterEra = await insertOne(
        db
          .insert(eras)
          .values({
            name: 'Era A 2',
            leagueId: league.leagueId,
            startDate: '2021-01-01',
          })
          .returning(),
      );
      const laterCompetition = await otherCompetition({
        name: 'Season A 3',
        eraId: laterEra.id,
        startDate: '2021-02-01',
      });
      const otherLeague = await seedLeague(db, 'B');
      await nominate('user 1');
      await nominate('user 2');
      // The same Discord id as the users: only by_bot tells them apart.
      await nominate('bot', { byBot: true });
      await nominate('removed', { removedAt: new Date() });
      await nominate('removed bot', { byBot: true, removedAt: new Date() });
      await nominate('same era', { competitionId: sameEra });
      await nominate('later era', {
        competitionId: laterCompetition,
        byBot: true,
      });
      await nominate('other league', {
        competitionId: otherLeague.competitionId,
      });
      await setStage('awarded');

      await expect(queries.countByNominator()).resolves.toEqual({
        byUsers: 4,
        byBot: 2,
      });
      await expect(
        queries.countByNominator({ leagueId: league.leagueId }),
      ).resolves.toEqual({ byUsers: 3, byBot: 2 });
      await expect(
        queries.countByNominator({ eraId: league.eraId }),
      ).resolves.toEqual({ byUsers: 3, byBot: 1 });
      await expect(
        queries.countByNominator({ competitionId: league.competitionId }),
      ).resolves.toEqual({ byUsers: 2, byBot: 1 });
    });

    it('counts zero when there are no standing nominations', async () => {
      await nominate('removed', { removedAt: new Date() });

      await expect(queries.countByNominator()).resolves.toEqual({
        byUsers: 0,
        byBot: 0,
      });
    });
  });
});
