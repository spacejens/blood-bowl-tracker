import 'reflect-metadata';

import type { Db } from '@blood-bowl-tracker/db';
import {
  coaches,
  competitionGroups,
  competitions,
  DB,
  eras,
  leagues,
  positions,
  positionsRaceEras,
  raceEras,
  races,
  teams,
  trophies,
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
import { PositionsQueriesService } from '../src/positions/positions-queries.service';
import { RacesQueriesService } from '../src/races/races-queries.service';
import { LikePatternService } from '../src/shared/like-pattern.service';
import { MatchOutcomeCountsService } from '../src/shared/match-outcome-counts.service';
import { TrophiesQueriesService } from '../src/trophies/trophies-queries.service';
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
  let racesQueries: RacesQueriesService;
  let positionsQueries: PositionsQueriesService;
  let trophiesQueries: TrophiesQueriesService;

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
        RacesQueriesService,
        PositionsQueriesService,
        TrophiesQueriesService,
        MatchOutcomeCountsService,
        LikePatternService,
        { provide: DB, useValue: db },
      ],
    }).compile();
    competitionsQueries = moduleRef.get(CompetitionsQueriesService);
    competitionGroupsQueries = moduleRef.get(CompetitionGroupsQueriesService);
    erasQueries = moduleRef.get(ErasQueriesService);
    leaguesQueries = moduleRef.get(LeaguesQueriesService);
    racesQueries = moduleRef.get(RacesQueriesService);
    positionsQueries = moduleRef.get(PositionsQueriesService);
    trophiesQueries = moduleRef.get(TrophiesQueriesService);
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

  async function seedRace(name: string): Promise<number> {
    const race = await insertOne(db.insert(races).values({ name }).returning());
    return race.id;
  }

  /** A position available to a race in each of the given race eras. */
  async function seedPosition(
    name: string,
    raceEraIds: number[],
  ): Promise<number> {
    const position = await insertOne(
      db.insert(positions).values({ name, isStarPlayer: false }).returning(),
    );
    for (const raceEraId of raceEraIds) {
      await db
        .insert(positionsRaceEras)
        .values({ positionId: position.id, raceEraId });
    }
    return position.id;
  }

  async function seedRaceEra(raceId: number, eraId: number): Promise<number> {
    const raceEra = await insertOne(
      db.insert(raceEras).values({ raceId, eraId }).returning(),
    );
    return raceEra.id;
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

  it('counts the teams of each requested race, including none', async () => {
    const coach = await insertOne(
      db.insert(coaches).values({ name: 'Jens' }).returning(),
    );
    const orcId = await seedRace('Orc');
    const dwarfId = await seedRace('Dwarf');
    const otherId = await seedRace('Human');
    await db.insert(teams).values(
      [orcId, orcId, otherId].map((raceId, index) => ({
        name: `Team ${index}`,
        raceId,
        coachId: coach.id,
      })),
    );

    expect(await racesQueries.getTeamCountsByIds([orcId, dwarfId])).toEqual(
      new Map([
        [orcId, 2],
        [dwarfId, 0],
      ]),
    );
  });

  it('names each race of a position once, sorted', async () => {
    const leagueId = await seedLeague('Old World League');
    const firstEraId = await seedEra(leagueId, '2015-01-01', '2018-12-31');
    const secondEraId = await seedEra(leagueId, '2019-01-01', null);
    const humanId = await seedRace('Human');
    const dwarfId = await seedRace('Dwarf');
    const humanFirst = await seedRaceEra(humanId, firstEraId);
    const humanSecond = await seedRaceEra(humanId, secondEraId);
    const dwarfSecond = await seedRaceEra(dwarfId, secondEraId);
    const shared = await seedPosition('Blitzer', [
      humanFirst,
      humanSecond,
      dwarfSecond,
    ]);
    const single = await seedPosition('Lineman', [humanFirst, humanSecond]);
    const raceless = await seedPosition('Ghost', []);
    await seedPosition('Runner', [dwarfSecond]);

    expect(
      await positionsQueries.getRaceNamesByIds([shared, single, raceless]),
    ).toEqual(
      new Map([
        [shared, ['Dwarf', 'Human']],
        [single, ['Human']],
      ]),
    );
  });

  it('summarizes group-scoped and league-scoped trophies', async () => {
    const leagueId = await seedLeague('Old World League');
    const groupId = await seedGroup(leagueId, 'Major');
    const shared = {
      awardRuleKind: 'manual' as const,
      awardProcedure: 'Voted for by the coaches.',
      sortOrder: 1,
    };
    const groupTrophy = await insertOne(
      db
        .insert(trophies)
        .values({
          ...shared,
          name: 'Major Gold',
          recipientKind: 'team',
          description: 'Major season winner.',
          competitionGroupId: groupId,
        })
        .returning(),
    );
    const leagueTrophy = await insertOne(
      db
        .insert(trophies)
        .values({
          ...shared,
          name: 'Hall of Fame',
          recipientKind: 'player',
          leagueId,
        })
        .returning(),
    );
    await db.insert(trophies).values({
      ...shared,
      name: 'Not asked for',
      recipientKind: 'player',
      leagueId,
    });

    expect(
      await trophiesQueries.getSummariesByIds([
        groupTrophy.id,
        leagueTrophy.id,
      ]),
    ).toEqual(
      new Map([
        [
          groupTrophy.id,
          {
            scopeName: 'Major',
            recipientKind: 'team',
            description: 'Major season winner.',
          },
        ],
        [
          leagueTrophy.id,
          {
            scopeName: 'Old World League',
            recipientKind: 'player',
            description: null,
          },
        ],
      ]),
    );
  });
});
