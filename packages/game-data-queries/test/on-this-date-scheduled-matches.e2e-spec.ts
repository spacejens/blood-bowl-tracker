import 'reflect-metadata';

import type { Db } from '@blood-bowl-tracker/db';
import { DB, eq, matches } from '@blood-bowl-tracker/db';
import {
  closeTestDb,
  resetGameDataTables,
} from '@blood-bowl-tracker/db/test-helpers';
import type { FactScope } from '@blood-bowl-tracker/game-data';
import { MatchScopeFilterService } from '@blood-bowl-tracker/game-data';
import { Test } from '@nestjs/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { OnThisDateScheduledMatchesService } from '../src/insights/on-this-date-scheduled-matches.service';
import { connectTestDb } from './e2e-database';
import type { LeagueFixture } from './match-fixtures';
import { joinEra, planMatch, seedLeague, seedTeam } from './match-fixtures';

const DAY_MS = 24 * 60 * 60 * 1000;

describe('OnThisDateScheduledMatchesService (real Postgres)', () => {
  let db: Db;
  let service: OnThisDateScheduledMatchesService;
  let league: LeagueFixture;
  let homeTeamId: number;
  let awayTeamId: number;
  let home: number;
  let away: number;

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
        OnThisDateScheduledMatchesService,
        MatchScopeFilterService,
        { provide: DB, useValue: db },
      ],
    }).compile();
    service = moduleRef.get(OnThisDateScheduledMatchesService);
    league = await seedLeague(db, 'One');
    homeTeamId = await seedTeam(db, 'Home');
    awayTeamId = await seedTeam(db, 'Away');
    home = await joinEra(db, homeTeamId, league.eraId);
    away = await joinEra(db, awayTeamId, league.eraId);
  });

  function schedule(scheduledAt?: Date): Promise<number> {
    return planMatch(db, {
      competitionId: league.competitionId,
      teamEraIds: [home, away],
      ...(scheduledAt !== undefined && { scheduledAt }),
    });
  }

  async function listedIds(
    date: { month: number; day: number },
    scope: FactScope = {},
  ): Promise<number[]> {
    const listed = await service.listScheduledMatches({ ...date, scope });
    return listed.map((match) => match.matchId);
  }

  function monthDayOf(date: Date): { month: number; day: number } {
    return { month: date.getUTCMonth() + 1, day: date.getUTCDate() };
  }

  it('returns the scheduled time, the competition and both teams with race and coach', async () => {
    const scheduledAt = new Date('2099-06-01T19:00:00Z');
    const matchId = await schedule(scheduledAt);

    await expect(
      service.listScheduledMatches({ month: 6, day: 1, scope: {} }),
    ).resolves.toEqual([
      {
        matchId,
        scheduledAt,
        competitionName: 'Season One 1',
        teams: [
          {
            teamId: homeTeamId,
            teamName: 'Home',
            raceName: 'Home Race',
            coachName: 'Home Coach',
          },
          {
            teamId: awayTeamId,
            teamName: 'Away',
            raceName: 'Away Race',
            coachName: 'Away Coach',
          },
        ],
      },
    ]);
  });

  it('matches the UTC calendar date in any year, earliest first with ties by id', async () => {
    const nextYear = await schedule(new Date('2100-06-01T00:00:00Z'));
    const endOfDay = await schedule(new Date('2099-06-01T23:59:59Z'));
    const tied = await schedule(new Date('2099-06-01T23:59:59Z'));
    await schedule(new Date('2099-05-31T23:59:59Z'));
    await schedule(new Date('2099-06-02T00:00:00Z'));

    await expect(listedIds({ month: 6, day: 1 })).resolves.toEqual([
      endOfDay,
      tied,
      nextYear,
    ]);
  });

  it('lists February 29 only for February 29', async () => {
    const leapDay = await schedule(new Date('2096-02-29T12:00:00Z'));

    await expect(listedIds({ month: 2, day: 29 })).resolves.toEqual([leapDay]);
    await expect(listedIds({ month: 2, day: 28 })).resolves.toEqual([]);
    await expect(listedIds({ month: 3, day: 1 })).resolves.toEqual([]);
  });

  // The fixture's "today" comes from this process's clock and the query's from
  // the database's, so a run that crosses UTC midnight between the two fails.
  // The retry reseeds and rereads the date.
  it(
    'keeps a match from the start of today and drops one from yesterday',
    { retry: 1 },
    async () => {
      const startOfToday = new Date(Math.floor(Date.now() / DAY_MS) * DAY_MS);
      const endOfYesterday = new Date(startOfToday.getTime() - 1000);
      const today = await schedule(startOfToday);
      await schedule(endOfYesterday);

      await expect(listedIds(monthDayOf(startOfToday))).resolves.toEqual([
        today,
      ]);
      await expect(listedIds(monthDayOf(endOfYesterday))).resolves.toEqual([]);
    },
  );

  it('leaves out planned matches without a date and played matches', async () => {
    await schedule();
    const played = await schedule(new Date('2099-06-01T19:00:00Z'));
    await db
      .update(matches)
      .set({ scheduledAt: null, playedAt: new Date('2099-06-01T19:00:00Z') })
      .where(eq(matches.id, played));

    await expect(listedIds({ month: 6, day: 1 })).resolves.toEqual([]);
  });

  it('narrows by league, era, competition and match category', async () => {
    const other = await seedLeague(db, 'Two');
    const matchId = await schedule(new Date('2099-06-01T19:00:00Z'));
    const date = { month: 6, day: 1 };

    const inside: FactScope[] = [
      { leagueId: league.leagueId },
      { eraId: league.eraId },
      { competitionId: league.competitionId },
      { category: 'normal' },
    ];
    for (const scope of inside) {
      await expect(listedIds(date, scope)).resolves.toEqual([matchId]);
    }
    const outside: FactScope[] = [
      { leagueId: other.leagueId },
      { eraId: other.eraId },
      { competitionId: other.competitionId },
      { category: 'cup_final' },
    ];
    for (const scope of outside) {
      await expect(listedIds(date, scope)).resolves.toEqual([]);
    }
  });
});
