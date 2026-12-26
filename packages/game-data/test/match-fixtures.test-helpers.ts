import type { Db } from '@blood-bowl-tracker/db';
import {
  coaches,
  competitionGroups,
  competitions,
  eras,
  externalSystems,
  leagues,
  races,
  teamEras,
  teams,
} from '@blood-bowl-tracker/db';
import { defined } from '@blood-bowl-tracker/test-support';

import { insertOne } from './e2e-database';

/** Test-only seed. Do not import from production code. */
export interface MatchFixtures {
  externalSystemId: number;
  competitionId: number;
  /** The two teams a seeded match is between. */
  teamEraIds: [number, number];
  /** Two more teams of the same era, to change a match's teams to. */
  otherTeamEraIds: [number, number];
}

/** One season competition with four teams, and an external system. */
export async function seedMatchFixtures(db: Db): Promise<MatchFixtures> {
  const system = await insertOne(
    db
      .insert(externalSystems)
      .values({ name: 'Test System', category: 'imported_data_source' })
      .returning(),
  );
  const league = await insertOne(
    db.insert(leagues).values({ name: 'Upcoming League' }).returning(),
  );
  const era = await insertOne(
    db
      .insert(eras)
      .values({
        name: 'Upcoming Era',
        leagueId: league.id,
        startDate: '2020-01-01',
      })
      .returning(),
  );
  const group = await insertOne(
    db
      .insert(competitionGroups)
      .values({
        name: 'Upcoming Season',
        leagueId: league.id,
        namePattern: '^Upcoming Season$',
      })
      .returning(),
  );
  const competition = await insertOne(
    db
      .insert(competitions)
      .values({
        name: 'Upcoming Season',
        type: 'season',
        eraId: era.id,
        competitionGroupId: group.id,
      })
      .returning(),
  );
  const coach = await insertOne(
    db.insert(coaches).values({ name: 'Coach' }).returning(),
  );
  const race = await insertOne(
    db.insert(races).values({ name: 'Race' }).returning(),
  );
  const teamRows = await db
    .insert(teams)
    .values(
      ['Home', 'Away', 'Third', 'Fourth'].map((name) => ({
        name,
        raceId: race.id,
        coachId: coach.id,
      })),
    )
    .returning();
  const [home, away, third, fourth] = await db
    .insert(teamEras)
    .values(teamRows.map((team) => ({ teamId: team.id, eraId: era.id })))
    .returning();
  return {
    externalSystemId: system.id,
    competitionId: competition.id,
    teamEraIds: [defined(home).id, defined(away).id],
    otherTeamEraIds: [defined(third).id, defined(fourth).id],
  };
}
