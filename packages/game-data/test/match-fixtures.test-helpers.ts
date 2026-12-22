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
    teamEraIds: [home.id, away.id],
    otherTeamEraIds: [third.id, fourth.id],
  };
}
