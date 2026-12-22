import type { Db } from '@blood-bowl-tracker/db';
import {
  coaches,
  competitionGroups,
  competitions,
  DB,
  eq,
  eras,
  externalSystems,
  leagues,
  matches,
  races,
  teamEras,
  teams,
} from '@blood-bowl-tracker/db';
import {
  closeTestDb,
  resetGameDataTables,
} from '@blood-bowl-tracker/db/test-helpers';
import { Test } from '@nestjs/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { MatchOutcomeResolverService } from '../src/matches/match-outcome-resolver.service';
import { MatchOutcomesService } from '../src/matches/match-outcomes.service';
import { MatchesService } from '../src/matches/matches.service';
import { connectTestDb } from './e2e-database';

interface Fixtures {
  externalSystemId: number;
  competitionId: number;
  teamEraIds: [number, number];
}

async function seed(db: Db): Promise<Fixtures> {
  const [system] = await db
    .insert(externalSystems)
    .values({ name: 'Test System', category: 'imported_data_source' })
    .returning();
  const [league] = await db
    .insert(leagues)
    .values({ name: 'Upcoming League' })
    .returning();
  const [era] = await db
    .insert(eras)
    .values({
      name: 'Upcoming Era',
      leagueId: league.id,
      startDate: '2020-01-01',
    })
    .returning();
  const [group] = await db
    .insert(competitionGroups)
    .values({
      name: 'Upcoming Season',
      leagueId: league.id,
      namePattern: '^Upcoming Season$',
    })
    .returning();
  const [competition] = await db
    .insert(competitions)
    .values({
      name: 'Upcoming Season',
      type: 'season',
      eraId: era.id,
      competitionGroupId: group.id,
    })
    .returning();
  const [coach] = await db
    .insert(coaches)
    .values({ name: 'Coach' })
    .returning();
  const [race] = await db.insert(races).values({ name: 'Race' }).returning();
  const [home, away] = await db
    .insert(teams)
    .values([
      { name: 'Home', raceId: race.id, coachId: coach.id },
      { name: 'Away', raceId: race.id, coachId: coach.id },
    ])
    .returning();
  const [homeEra, awayEra] = await db
    .insert(teamEras)
    .values([
      { teamId: home.id, eraId: era.id },
      { teamId: away.id, eraId: era.id },
    ])
    .returning();
  return {
    externalSystemId: system.id,
    competitionId: competition.id,
    teamEraIds: [homeEra.id, awayEra.id],
  };
}

describe('Upcoming matches (real Postgres)', () => {
  let db: Db;
  let service: MatchesService;
  let outcomes: MatchOutcomesService;
  let fixtures: Fixtures;

  beforeAll(async () => {
    db = await connectTestDb();
  });

  afterAll(async () => {
    await closeTestDb(db);
  });

  beforeEach(async () => {
    await resetGameDataTables(db);
    fixtures = await seed(db);
    const moduleRef = await Test.createTestingModule({
      providers: [
        MatchesService,
        MatchOutcomesService,
        MatchOutcomeResolverService,
        { provide: DB, useValue: db },
      ],
    }).compile();
    service = moduleRef.get(MatchesService);
    outcomes = moduleRef.get(MatchOutcomesService);
  });

  const plan = () =>
    service.upsert({
      competitionId: fixtures.competitionId,
      name: 'Round 4',
      category: 'normal',
      scheduledAt: new Date('2027-01-05T19:00:00Z'),
      externalIds: [
        { externalSystemId: fixtures.externalSystemId, externalId: 'r4' },
      ],
      teamEraIds: fixtures.teamEraIds,
    });

  it('stores a planned match with its teams and no played time', async () => {
    const { match, created } = await plan();

    expect(created).toBe(true);
    expect(match.playedAt).toBeNull();
    expect(match.scheduledAt).toEqual(new Date('2027-01-05T19:00:00Z'));
    expect(match.winningMatchTeamId).toBeNull();
    expect(match.teamEraIds.sort()).toEqual([...fixtures.teamEraIds].sort());
  });

  it('completes the same row and clears its scheduled time when playedAt arrives', async () => {
    const { match: planned } = await plan();

    const { match: played, created } = await service.upsert({
      playedAt: new Date('2027-01-05T21:00:00Z'),
      externalIds: [
        { externalSystemId: fixtures.externalSystemId, externalId: 'r4' },
      ],
      teamEraIds: fixtures.teamEraIds,
    });

    expect(created).toBe(false);
    expect(played.id).toBe(planned.id);
    const [row] = await db
      .select()
      .from(matches)
      .where(eq(matches.id, planned.id));
    expect(row.playedAt).toEqual(new Date('2027-01-05T21:00:00Z'));
    expect(row.scheduledAt).toBeNull();
  });

  it('ignores scheduledAt for an already-played match', async () => {
    const externalIds = [
      { externalSystemId: fixtures.externalSystemId, externalId: 'r4' },
    ];
    const { match: played } = await service.upsert({
      competitionId: fixtures.competitionId,
      name: 'Round 4',
      category: 'normal',
      playedAt: new Date('2027-01-05T21:00:00Z'),
      externalIds,
      teamEraIds: fixtures.teamEraIds,
    });

    await service.upsert({
      name: 'Round 4b',
      scheduledAt: new Date('2027-02-01T19:00:00Z'),
      externalIds,
      teamEraIds: fixtures.teamEraIds,
    });

    const [row] = await db
      .select()
      .from(matches)
      .where(eq(matches.id, played.id));
    expect(row.playedAt).toEqual(new Date('2027-01-05T21:00:00Z'));
    expect(row.scheduledAt).toBeNull();
    expect(row.name).toBe('Round 4b');
  });

  it('reschedules a not-yet-played match', async () => {
    const { match: planned } = await plan();

    await service.upsert({
      scheduledAt: new Date('2027-02-01T19:00:00Z'),
      externalIds: [
        { externalSystemId: fixtures.externalSystemId, externalId: 'r4' },
      ],
      teamEraIds: fixtures.teamEraIds,
    });

    const [row] = await db
      .select()
      .from(matches)
      .where(eq(matches.id, planned.id));
    expect(row.playedAt).toBeNull();
    expect(row.scheduledAt).toEqual(new Date('2027-02-01T19:00:00Z'));
  });

  it('clears the scheduled time of a not-yet-played match, keeping it unplayed', async () => {
    const { match: planned } = await plan();

    await service.upsert({
      scheduledAt: null,
      externalIds: [
        { externalSystemId: fixtures.externalSystemId, externalId: 'r4' },
      ],
      teamEraIds: fixtures.teamEraIds,
    });

    const [row] = await db
      .select()
      .from(matches)
      .where(eq(matches.id, planned.id));
    expect(row.playedAt).toBeNull();
    expect(row.scheduledAt).toBeNull();
  });

  it('lists a planned match by external id until it is played', async () => {
    await plan();
    const upcoming = () =>
      service.findUpcomingExternalIds({
        competitionId: fixtures.competitionId,
        externalSystemId: fixtures.externalSystemId,
      });
    await expect(upcoming()).resolves.toEqual(['r4']);

    await service.upsert({
      playedAt: new Date('2027-01-05T21:00:00Z'),
      externalIds: [
        { externalSystemId: fixtures.externalSystemId, externalId: 'r4' },
      ],
      teamEraIds: fixtures.teamEraIds,
    });

    await expect(upcoming()).resolves.toEqual([]);
  });

  it("leaves another competition's planned match out of the list", async () => {
    await plan();
    const [own] = await db
      .select()
      .from(competitions)
      .where(eq(competitions.id, fixtures.competitionId));
    const [other] = await db
      .insert(competitions)
      .values({
        name: 'Other Season',
        type: 'season',
        eraId: own.eraId,
        competitionGroupId: own.competitionGroupId,
      })
      .returning();
    await service.upsert({
      competitionId: other.id,
      name: 'Round 1',
      category: 'normal',
      scheduledAt: new Date('2027-01-06T19:00:00Z'),
      externalIds: [
        { externalSystemId: fixtures.externalSystemId, externalId: 'other-r1' },
      ],
      teamEraIds: fixtures.teamEraIds,
    });

    await expect(
      service.findUpcomingExternalIds({
        competitionId: fixtures.competitionId,
        externalSystemId: fixtures.externalSystemId,
      }),
    ).resolves.toEqual(['r4']);
  });

  it('does not find a planned match by fixture', async () => {
    await plan();

    await expect(
      service.findByFixture({
        competitionId: fixtures.competitionId,
        name: 'Round 4',
        teamEraIds: fixtures.teamEraIds,
        externalSystemId: fixtures.externalSystemId,
      }),
    ).resolves.toEqual([]);
  });

  it('leaves a planned match out of outcome resolution', async () => {
    const { match } = await plan();

    const result = await outcomes.resolveForCompetition({
      competitionId: fixtures.competitionId,
      overrides: [],
      tieBreaks: [],
    });

    expect(result.resolvedMatchIds).not.toContain(match.id);
    expect(result.unresolvedMatchIds).not.toContain(match.id);
    const [row] = await db
      .select()
      .from(matches)
      .where(eq(matches.id, match.id));
    expect(row.winningMatchTeamId).toBeNull();
  });
});
