import 'reflect-metadata';

import type { Db } from '@blood-bowl-tracker/db';
import { DB, eras, matches, matchTeams } from '@blood-bowl-tracker/db';
import {
  closeTestDb,
  resetGameDataTables,
} from '@blood-bowl-tracker/db/test-helpers';
import { Test } from '@nestjs/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { CoachTeamSummariesService } from '../src/coaches/coach-team-summaries.service';
import { connectTestDb, insertOne } from './e2e-database';
import type { LeagueFixture } from './match-fixtures';
import {
  joinEra,
  planMatch,
  seedCoach,
  seedLeague,
  seedTeam,
} from './match-fixtures';

describe('CoachTeamSummariesService.getTeamSummariesByIds (real Postgres)', () => {
  let db: Db;
  let service: CoachTeamSummariesService;
  let league: LeagueFixture;
  let jens: number;

  beforeAll(async () => {
    db = await connectTestDb();
  });

  afterAll(async () => {
    await closeTestDb(db);
  });

  beforeEach(async () => {
    await resetGameDataTables(db);
    league = await seedLeague(db, 'A');
    jens = await seedCoach(db, 'Jens');
    const moduleRef = await Test.createTestingModule({
      providers: [CoachTeamSummariesService, { provide: DB, useValue: db }],
    }).compile();
    service = moduleRef.get(CoachTeamSummariesService);
  });

  /** One match played at `playedAt`, with only the given side recorded. */
  async function play(teamEraId: number, playedAt: string): Promise<void> {
    const match = await insertOne(
      db
        .insert(matches)
        .values({
          competitionId: league.competitionId,
          playedAt: new Date(playedAt),
          name: 'Match',
          category: 'normal',
        })
        .returning(),
    );
    await db.insert(matchTeams).values({ matchId: match.id, teamEraId });
  }

  it('names the most recently played team, over all teams and eras', async () => {
    const laterEra = await insertOne(
      db
        .insert(eras)
        .values({
          name: 'Later era',
          leagueId: league.leagueId,
          startDate: '2024-01-01',
        })
        .returning(),
    );
    const reavers = await seedTeam(db, 'Reavers', jens);
    const hoppers = await seedTeam(db, 'Hoppers', jens);
    await seedTeam(db, 'Never played', jens);
    const reaversEra = await joinEra(db, reavers, league.eraId);
    const reaversLaterEra = await joinEra(db, reavers, laterEra.id);
    const hoppersEra = await joinEra(db, hoppers, league.eraId);
    await play(reaversEra, '2019-12-31T23:30:00Z');
    await play(hoppersEra, '2022-05-01T12:00:00Z');
    await play(reaversLaterEra, '2026-01-01T00:30:00Z');

    expect(await service.getTeamSummariesByIds([jens])).toEqual(
      new Map([
        [
          jens,
          {
            latestTeamName: 'Reavers',
            teamCount: 3,
            played: { start: '2019-12-31', end: '2026-01-01' },
          },
        ],
      ]),
    );
  });

  it('picks the highest team id among teams last played on the same day', async () => {
    const older = await seedTeam(db, 'Older', jens);
    const newer = await seedTeam(db, 'Newer', jens);
    // The older team played later that day, which must not decide it.
    await play(await joinEra(db, older, league.eraId), '2026-03-01T20:00:00Z');
    await play(await joinEra(db, newer, league.eraId), '2026-03-01T10:00:00Z');

    const summaries = await service.getTeamSummariesByIds([jens]);

    expect(summaries.get(jens)?.latestTeamName).toBe('Newer');
  });

  it('ignores matches that are not played yet', async () => {
    const played = await seedTeam(db, 'Played', jens);
    const scheduled = await seedTeam(db, 'Scheduled', jens);
    await play(await joinEra(db, played, league.eraId), '2020-03-01T12:00:00Z');
    await planMatch(db, {
      competitionId: league.competitionId,
      teamEraIds: [await joinEra(db, scheduled, league.eraId)],
      scheduledAt: new Date('2027-03-01T12:00:00Z'),
    });

    expect(await service.getTeamSummariesByIds([jens])).toEqual(
      new Map([
        [
          jens,
          {
            latestTeamName: 'Played',
            teamCount: 2,
            played: { start: '2020-03-01', end: '2020-03-01' },
          },
        ],
      ]),
    );
  });

  it('names the highest team id for a coach with no played match', async () => {
    await seedTeam(db, 'First', jens);
    await seedTeam(db, 'Second', jens);

    expect(await service.getTeamSummariesByIds([jens])).toEqual(
      new Map([
        [jens, { latestTeamName: 'Second', teamCount: 2, played: undefined }],
      ]),
    );
  });

  it('keeps coaches apart, leaving out those without a team or not asked for', async () => {
    const roze = await seedCoach(db, 'Roze');
    const teamless = await seedCoach(db, 'Teamless');
    const other = await seedCoach(db, 'Other');
    const reavers = await seedTeam(db, 'Reavers', jens);
    const grinders = await seedTeam(db, 'Grinders', roze);
    await seedTeam(db, 'Others', other);
    await play(
      await joinEra(db, reavers, league.eraId),
      '2020-03-01T12:00:00Z',
    );
    await play(
      await joinEra(db, grinders, league.eraId),
      '2021-03-01T12:00:00Z',
    );

    expect(await service.getTeamSummariesByIds([jens, roze, teamless])).toEqual(
      new Map([
        [
          jens,
          {
            latestTeamName: 'Reavers',
            teamCount: 1,
            played: { start: '2020-03-01', end: '2020-03-01' },
          },
        ],
        [
          roze,
          {
            latestTeamName: 'Grinders',
            teamCount: 1,
            played: { start: '2021-03-01', end: '2021-03-01' },
          },
        ],
      ]),
    );
  });
});
