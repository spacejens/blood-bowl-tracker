import 'reflect-metadata';

import type { Db } from '@blood-bowl-tracker/db';
import {
  competitions,
  DB,
  eq,
  eras,
  matches,
  matchEvents,
  matchTeams,
} from '@blood-bowl-tracker/db';
import {
  closeTestDb,
  resetGameDataTables,
} from '@blood-bowl-tracker/db/test-helpers';
import { FACT_SCOPE_ALL_TIME } from '@blood-bowl-tracker/game-data';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { CoachAverageStatisticsService } from '../src/coaches/coach-average-statistics.service';
import { CompetitionsQueriesService } from '../src/competitions/competitions-queries.service';
import { MatchesQueriesService } from '../src/matches/matches-queries.service';
import { RacesQueriesService } from '../src/races/races-queries.service';
import { LikePatternService } from '../src/shared/like-pattern.service';
import { MatchOutcomeCountsService } from '../src/shared/match-outcome-counts.service';
import { PerMatchAverageSqlService } from '../src/shared/per-match-average-sql.service';
import { connectTestDb, insertOne } from './e2e-database';
import type { LeagueFixture } from './match-fixtures';
import {
  joinEra,
  planMatch,
  playMatches,
  seedLeague,
  seedTeam,
} from './match-fixtures';

describe('Readers of matches that are not yet played (real Postgres)', () => {
  let db: Db;
  let matchesQueries: MatchesQueriesService;
  let outcomeCounts: MatchOutcomeCountsService;
  let racesQueries: RacesQueriesService;
  let competitionsQueries: CompetitionsQueriesService;
  let coachAverages: CoachAverageStatisticsService;
  let league: LeagueFixture;
  let home: number;
  let away: number;
  let upcomingMatchId: number;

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
        MatchesQueriesService,
        MatchOutcomeCountsService,
        RacesQueriesService,
        CompetitionsQueriesService,
        CoachAverageStatisticsService,
        PerMatchAverageSqlService,
        LikePatternService,
        { provide: DB, useValue: db },
      ],
    }).compile();
    matchesQueries = moduleRef.get(MatchesQueriesService);
    outcomeCounts = moduleRef.get(MatchOutcomeCountsService);
    racesQueries = moduleRef.get(RacesQueriesService);
    competitionsQueries = moduleRef.get(CompetitionsQueriesService);
    coachAverages = moduleRef.get(CoachAverageStatisticsService);
    league = await seedLeague(db, 'Upcoming');
    home = await joinEra(db, await seedTeam(db, 'Home'), league.eraId);
    away = await joinEra(db, await seedTeam(db, 'Away'), league.eraId);
    // One played draw, then one upcoming match between the same teams.
    await playMatches(db, {
      count: 1,
      competitionId: league.competitionId,
      sides: [
        { teamEraId: home, score: 1, events: [{ eventType: 'weather' }] },
        { teamEraId: away, score: 1 },
      ],
    });
    upcomingMatchId = await planMatch(db, {
      competitionId: league.competitionId,
      teamEraIds: [home, away],
      scheduledAt: new Date('2027-01-05T19:00:00Z'),
    });
    const [upcomingSide] = await db
      .select()
      .from(matchTeams)
      .where(eq(matchTeams.matchId, upcomingMatchId));
    await db.insert(matchEvents).values({
      matchId: upcomingMatchId,
      actingMatchTeamId: defined(upcomingSide).id,
      eventType: 'weather',
    });
  });

  it('counts only the played match in the total and per competition', async () => {
    await expect(matchesQueries.countAll()).resolves.toBe(1);
    await expect(
      matchesQueries.countByCompetition(league.competitionId),
    ).resolves.toBe(1);
  });

  it('splits the upcoming matches into scheduled and planned', async () => {
    await planMatch(db, {
      competitionId: league.competitionId,
      teamEraIds: [home, away],
    });
    await planMatch(db, {
      competitionId: league.competitionId,
      teamEraIds: [home, away],
    });

    await expect(
      matchesQueries.countUpcomingByCompetition(league.competitionId),
    ).resolves.toEqual({ scheduled: 1, planned: 2 });
  });

  describe('countByStatus', () => {
    /** Another competition in the given era, in the league's own group. */
    async function addCompetition(eraId: number): Promise<number> {
      const [existing] = await db
        .select()
        .from(competitions)
        .where(eq(competitions.id, league.competitionId));
      const added = await insertOne(
        db
          .insert(competitions)
          .values({
            name: `Extra in era ${eraId}`,
            type: 'season',
            eraId,
            competitionGroupId: defined(existing).competitionGroupId,
          })
          .returning(),
      );
      return added.id;
    }

    it('splits the matches per scope', async () => {
      // One planned match in each wider scope, so that every scope has a
      // different planned count.
      const sameEra = await addCompetition(league.eraId);
      await planMatch(db, {
        competitionId: sameEra,
        teamEraIds: [home, away],
      });
      const laterEra = await insertOne(
        db
          .insert(eras)
          .values({
            name: 'Later era',
            leagueId: league.leagueId,
            startDate: '2021-01-01',
          })
          .returning(),
      );
      await planMatch(db, {
        competitionId: await addCompetition(laterEra.id),
        teamEraIds: [],
      });
      const otherLeague = await seedLeague(db, 'Other');
      await planMatch(db, {
        competitionId: otherLeague.competitionId,
        teamEraIds: [],
      });

      await expect(
        matchesQueries.countByStatus({ competitionId: league.competitionId }),
      ).resolves.toEqual({ planned: 0, scheduled: 1, played: 1 });
      await expect(
        matchesQueries.countByStatus({ eraId: league.eraId }),
      ).resolves.toEqual({ planned: 1, scheduled: 1, played: 1 });
      await expect(
        matchesQueries.countByStatus({ leagueId: league.leagueId }),
      ).resolves.toEqual({ planned: 2, scheduled: 1, played: 1 });
      await expect(
        matchesQueries.countByStatus(FACT_SCOPE_ALL_TIME),
      ).resolves.toEqual({ planned: 3, scheduled: 1, played: 1 });
    });

    it('counts a match with no teams in every scope', async () => {
      await planMatch(db, {
        competitionId: league.competitionId,
        teamEraIds: [],
      });

      for (const scope of [
        FACT_SCOPE_ALL_TIME,
        { leagueId: league.leagueId },
        { eraId: league.eraId },
        { competitionId: league.competitionId },
      ]) {
        await expect(matchesQueries.countByStatus(scope)).resolves.toEqual({
          planned: 1,
          scheduled: 1,
          played: 1,
        });
      }
    });

    it('leaves out a removed match', async () => {
      await db
        .update(matches)
        .set({ removed: true })
        .where(eq(matches.id, upcomingMatchId));

      await expect(
        matchesQueries.countByStatus(FACT_SCOPE_ALL_TIME),
      ).resolves.toEqual({ planned: 0, scheduled: 0, played: 1 });
    });

    it('counts a match whose scheduled time has passed as scheduled', async () => {
      await planMatch(db, {
        competitionId: league.competitionId,
        teamEraIds: [home, away],
        scheduledAt: new Date('2020-03-01T19:00:00Z'),
      });

      await expect(
        matchesQueries.countByStatus(FACT_SCOPE_ALL_TIME),
      ).resolves.toEqual({ planned: 0, scheduled: 2, played: 1 });
    });
  });

  it('counts only the played match per era and per league', async () => {
    await expect(matchesQueries.countByEra(league.eraId)).resolves.toBe(1);
    await expect(matchesQueries.countByLeague(league.leagueId)).resolves.toBe(
      1,
    );
  });

  it('counts only events of the played match per era, league and competition', async () => {
    await expect(
      matchesQueries.countMatchEventsByEra(league.eraId),
    ).resolves.toBe(1);
    await expect(
      matchesQueries.countMatchEventsByLeague(league.leagueId),
    ).resolves.toBe(1);
    await expect(
      matchesQueries.countMatchEventsByCompetition(league.competitionId),
    ).resolves.toBe(1);
  });

  it('does not count the upcoming match as a draw', async () => {
    const rows = await outcomeCounts.countMatchesWithOutcomeByTeam({
      outcome: 'drawn',
      scope: FACT_SCOPE_ALL_TIME,
      limit: 10,
    });

    expect(rows.map((row) => row.count)).toEqual([1, 1]);
  });

  it('counts matches played per race from the played match only', async () => {
    const rows = await racesQueries.countMatchesPlayedByRace(
      FACT_SCOPE_ALL_TIME,
      10,
    );

    expect(rows.map((row) => row.count)).toEqual([1, 1]);
  });

  it('does not let the upcoming match lift a coach over the five-match floor', async () => {
    // Four played matches plus the upcoming one is five rows, but only four
    // are played, so neither coach qualifies.
    await playMatches(db, {
      count: 3,
      competitionId: league.competitionId,
      sides: [
        { teamEraId: home, score: 1 },
        { teamEraId: away, score: 1 },
      ],
    });

    await expect(
      coachAverages.averageTouchdownsScoredByCoach(
        FACT_SCOPE_ALL_TIME,
        'desc',
        10,
      ),
    ).resolves.toEqual([]);
  });

  it('still lists a competition whose only match is upcoming, after played ones', async () => {
    const [existing] = await db
      .select()
      .from(competitions)
      .where(eq(competitions.id, league.competitionId));
    const upcomingOnly = await insertOne(
      db
        .insert(competitions)
        .values({
          name: 'Upcoming only',
          type: 'season',
          eraId: league.eraId,
          competitionGroupId: defined(existing).competitionGroupId,
          startDate: '2020-03-01',
        })
        .returning(),
    );
    await planMatch(db, {
      competitionId: upcomingOnly.id,
      teamEraIds: [home, away],
    });

    const listed = await competitionsQueries.listByEraChronological(
      league.eraId,
    );

    expect(listed.map((row) => row.id)).toEqual([
      league.competitionId,
      upcomingOnly.id,
    ]);
  });
});
