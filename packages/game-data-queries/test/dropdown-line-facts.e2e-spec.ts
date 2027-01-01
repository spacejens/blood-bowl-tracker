import 'reflect-metadata';

import type { Db } from '@blood-bowl-tracker/db';
import {
  competitionGroups,
  competitions,
  DB,
  eras,
  leagues,
} from '@blood-bowl-tracker/db';
import {
  closeTestDb,
  resetGameDataTables,
} from '@blood-bowl-tracker/db/test-helpers';
import { Test } from '@nestjs/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { CompetitionGroupsQueriesService } from '../src/competition-groups/competition-groups-queries.service';
import { CompetitionsQueriesService } from '../src/competitions/competitions-queries.service';
import { ErasQueriesService } from '../src/eras/eras-queries.service';
import { LeaguesQueriesService } from '../src/leagues/leagues-queries.service';
import { LikePatternService } from '../src/shared/like-pattern.service';
import { connectTestDb, insertOne } from './e2e-database';

interface Dates {
  startDate: string | null;
  endDate: string | null;
}

const NOT_STARTED: Dates = { startDate: null, endDate: null };
const SPRING_2019: Dates = { startDate: '2019-02-01', endDate: '2019-05-01' };
const SPRING_2021: Dates = { startDate: '2021-02-01', endDate: '2021-05-01' };
const ONGOING_2020: Dates = { startDate: '2020-02-01', endDate: null };

describe('Facts behind dropdown second lines (real Postgres)', () => {
  let db: Db;
  let competitionsQueries: CompetitionsQueriesService;
  let competitionGroupsQueries: CompetitionGroupsQueriesService;
  let erasQueries: ErasQueriesService;
  let leaguesQueries: LeaguesQueriesService;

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
        CompetitionsQueriesService,
        CompetitionGroupsQueriesService,
        ErasQueriesService,
        LeaguesQueriesService,
        LikePatternService,
        { provide: DB, useValue: db },
      ],
    }).compile();
    competitionsQueries = moduleRef.get(CompetitionsQueriesService);
    competitionGroupsQueries = moduleRef.get(CompetitionGroupsQueriesService);
    erasQueries = moduleRef.get(ErasQueriesService);
    leaguesQueries = moduleRef.get(LeaguesQueriesService);
  });

  async function seedLeague(name: string): Promise<number> {
    const league = await insertOne(
      db.insert(leagues).values({ name }).returning(),
    );
    return league.id;
  }

  async function seedEra(
    leagueId: number,
    startDate: string,
    endDate: string | null,
  ): Promise<number> {
    const era = await insertOne(
      db
        .insert(eras)
        .values({ name: `Era ${startDate}`, leagueId, startDate, endDate })
        .returning(),
    );
    return era.id;
  }

  async function seedGroup(leagueId: number, name: string): Promise<number> {
    const group = await insertOne(
      db
        .insert(competitionGroups)
        .values({ name, leagueId, namePattern: `^${name}$` })
        .returning(),
    );
    return group.id;
  }

  async function seedCompetition(
    eraId: number,
    competitionGroupId: number,
    dates: Dates,
  ): Promise<number> {
    const competition = await insertOne(
      db
        .insert(competitions)
        .values({
          name: 'Season',
          type: 'season',
          eraId,
          competitionGroupId,
          ...dates,
        })
        .returning(),
    );
    return competition.id;
  }

  it('reads the league and dates of the requested competitions and eras', async () => {
    const leagueId = await seedLeague('Old World League');
    const eraId = await seedEra(leagueId, '2019-01-01', null);
    const otherEraId = await seedEra(leagueId, '2015-01-01', '2018-12-31');
    const groupId = await seedGroup(leagueId, 'Major');
    const ended = await seedCompetition(eraId, groupId, SPRING_2019);
    const notStarted = await seedCompetition(eraId, groupId, NOT_STARTED);
    await seedCompetition(otherEraId, groupId, SPRING_2021);

    expect(
      await competitionsQueries.getLeagueAndDatesByIds([ended, notStarted]),
    ).toEqual(
      new Map([
        [ended, { leagueName: 'Old World League', ...SPRING_2019 }],
        [notStarted, { leagueName: 'Old World League', ...NOT_STARTED }],
      ]),
    );
    expect(await erasQueries.getLeagueAndDatesByIds([eraId])).toEqual(
      new Map([
        [
          eraId,
          {
            leagueName: 'Old World League',
            startDate: '2019-01-01',
            endDate: null,
          },
        ],
      ]),
    );
  });

  it.each<[string, Dates[], Dates]>([
    ['no competitions', [], NOT_STARTED],
    ['only competitions that have not started', [NOT_STARTED], NOT_STARTED],
    [
      'ended competitions and one that has not started',
      [SPRING_2021, SPRING_2019, NOT_STARTED],
      { startDate: '2019-02-01', endDate: '2021-05-01' },
    ],
    [
      'an ongoing competition that is not the latest',
      [SPRING_2019, ONGOING_2020, SPRING_2021],
      { startDate: '2019-02-01', endDate: null },
    ],
    [
      'an end date on a competition that has not started',
      [SPRING_2019, { startDate: null, endDate: '2030-01-01' }],
      SPRING_2019,
    ],
  ])('summarizes a group with %s', async (_case, seeded, expected) => {
    const leagueId = await seedLeague('Old World League');
    const eraId = await seedEra(leagueId, '2019-01-01', null);
    const groupId = await seedGroup(leagueId, 'Major');
    const otherGroupId = await seedGroup(leagueId, 'Minor');
    for (const dates of seeded) {
      await seedCompetition(eraId, groupId, dates);
    }
    await seedCompetition(eraId, otherGroupId, {
      startDate: '2010-01-01',
      endDate: '2030-01-01',
    });

    expect(await competitionGroupsQueries.getSummariesByIds([groupId])).toEqual(
      new Map([
        [
          groupId,
          {
            leagueName: 'Old World League',
            competitionCount: seeded.length,
            ...expected,
          },
        ],
      ]),
    );
  });

  it('summarizes leagues, counting each era once', async () => {
    const endedId = await seedLeague('Ended');
    const first = await seedEra(endedId, '2015-01-01', '2018-12-31');
    await seedEra(endedId, '2019-01-01', '2021-12-31');
    const groupId = await seedGroup(endedId, 'Major');
    await seedCompetition(first, groupId, SPRING_2019);
    await seedCompetition(first, groupId, NOT_STARTED);

    const ongoingId = await seedLeague('Ongoing');
    await seedEra(ongoingId, '2019-01-01', null);
    await seedEra(ongoingId, '2022-01-01', '2022-12-31');

    const emptyId = await seedLeague('Empty');

    expect(
      await leaguesQueries.getSummariesByIds([endedId, ongoingId, emptyId]),
    ).toEqual(
      new Map([
        [
          endedId,
          {
            eraCount: 2,
            competitionCount: 2,
            startDate: '2015-01-01',
            endDate: '2021-12-31',
          },
        ],
        [
          ongoingId,
          {
            eraCount: 2,
            competitionCount: 0,
            startDate: '2019-01-01',
            endDate: null,
          },
        ],
        [emptyId, { eraCount: 0, competitionCount: 0, ...NOT_STARTED }],
      ]),
    );
  });
});
