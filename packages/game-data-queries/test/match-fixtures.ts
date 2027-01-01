import type { Db } from '@blood-bowl-tracker/db';
import {
  coaches,
  competitionGroups,
  competitions,
  eras,
  leagues,
  matches,
  matchEvents,
  matchTeams,
  races,
  teamEras,
  teams,
} from '@blood-bowl-tracker/db';
import type {
  ActionType,
  ConsequenceType,
  EventType,
  MatchCategory,
} from '@blood-bowl-tracker/domain-enums';
import { defined } from '@blood-bowl-tracker/test-support';

import { insertOne } from './e2e-database';

/* Seed helpers shared by the per-match average e2e specs. */

export interface LeagueFixture {
  leagueId: number;
  eraId: number;
  competitionId: number;
}

/**
 * One event recorded on a side: an action it took (`actionType`, keyed on the
 * acting side) and/or a consequence (`consequenceType`, keyed on the
 * consequence side), or an actor-less event (`eventType`, e.g. a weather
 * roll) that records no side at all. The consequence lands on the recording
 * side unless `victimSide` names another side by its index in
 * `PlayMatchesOptions.sides`, which is how one row records a foul by one side
 * injuring the other. `victimPlayerId` names the player the event befell; on
 * its own it records a victim whose side the row does not name.
 */
export interface SideEvent {
  actionType?: ActionType;
  consequenceType?: ConsequenceType;
  eventType?: EventType;
  victimSide?: number;
  victimPlayerId?: number;
}

export interface MatchSide {
  teamEraId: number;
  score: number;
  /** Events recorded on this side in every one of the matches. */
  events?: SideEvent[];
}

export interface PlayMatchesOptions {
  count: number;
  competitionId: number;
  category?: MatchCategory;
  sides: MatchSide[];
}

/** One league with one era and one season competition in it. */
export async function seedLeague(
  db: Db,
  suffix: string,
): Promise<LeagueFixture> {
  const league = await insertOne(
    db
      .insert(leagues)
      .values({ name: `League ${suffix}` })
      .returning(),
  );
  const era = await insertOne(
    db
      .insert(eras)
      .values({
        name: `Era ${suffix}`,
        leagueId: league.id,
        startDate: '2020-01-01',
      })
      .returning(),
  );
  const group = await insertOne(
    db
      .insert(competitionGroups)
      .values({
        name: `Season ${suffix}`,
        leagueId: league.id,
        namePattern: `^Season ${suffix}\\s*\\d+$`,
      })
      .returning(),
  );
  const competition = await insertOne(
    db
      .insert(competitions)
      .values({
        name: `Season ${suffix} 1`,
        type: 'season',
        eraId: era.id,
        competitionGroupId: group.id,
        startDate: '2020-02-01',
      })
      .returning(),
  );
  return {
    leagueId: league.id,
    eraId: era.id,
    competitionId: competition.id,
  };
}

/** A coach; returns the coach id. */
export async function seedCoach(db: Db, name: string): Promise<number> {
  const coach = await insertOne(
    db.insert(coaches).values({ name }).returning(),
  );
  return coach.id;
}

/**
 * A team with its own race; returns the team id. The team gets its own coach
 * (named `<name> Coach`) unless `coachId` names an existing one.
 */
export async function seedTeam(
  db: Db,
  name: string,
  coachId?: number,
): Promise<number> {
  const race = await insertOne(
    db
      .insert(races)
      .values({ name: `${name} Race` })
      .returning(),
  );
  const teamCoachId = coachId ?? (await seedCoach(db, `${name} Coach`));
  const team = await insertOne(
    db
      .insert(teams)
      .values({ name, raceId: race.id, coachId: teamCoachId })
      .returning(),
  );
  return team.id;
}

/** Enter a team into an era; returns the team era id. */
export async function joinEra(
  db: Db,
  teamId: number,
  eraId: number,
): Promise<number> {
  const teamEra = await insertOne(
    db.insert(teamEras).values({ teamId, eraId }).returning(),
  );
  return teamEra.id;
}

/** Record `count` identical matches between the given sides. */
export async function playMatches(
  db: Db,
  options: PlayMatchesOptions,
): Promise<void> {
  for (let i = 0; i < options.count; i += 1) {
    const match = await insertOne(
      db
        .insert(matches)
        .values({
          competitionId: options.competitionId,
          playedAt: new Date(Date.UTC(2020, 2, 1 + i, 12)),
          name: `Match ${i + 1}`,
          category: options.category ?? 'normal',
        })
        .returning(),
    );
    const matchTeamIds: number[] = [];
    for (const { teamEraId, score } of options.sides) {
      const matchTeam = await insertOne(
        db
          .insert(matchTeams)
          .values({ matchId: match.id, teamEraId, score })
          .returning(),
      );
      matchTeamIds.push(matchTeam.id);
    }
    const events = options.sides.flatMap(({ events: sideEvents = [] }, index) =>
      sideEvents.map((event) => ({
        matchId: match.id,
        actingMatchTeamId:
          event.actionType === undefined
            ? undefined
            : defined(matchTeamIds[index]),
        actionType: event.actionType,
        consequenceMatchTeamId:
          event.consequenceType === undefined
            ? undefined
            : defined(matchTeamIds[event.victimSide ?? index]),
        consequenceType: event.consequenceType,
        consequencePlayerId: event.victimPlayerId,
        eventType: event.eventType,
      })),
    );
    if (events.length > 0) {
      await db.insert(matchEvents).values(events);
    }
  }
}

export interface PlanMatchOptions {
  competitionId: number;
  teamEraIds: number[];
  scheduledAt?: Date;
}

/**
 * One match that is not yet played: no played time, no winner, and a
 * `match_teams` row at score 0 per team era (none when `teamEraIds` is
 * empty). Returns the match id.
 */
export async function planMatch(
  db: Db,
  options: PlanMatchOptions,
): Promise<number> {
  const match = await insertOne(
    db
      .insert(matches)
      .values({
        competitionId: options.competitionId,
        scheduledAt: options.scheduledAt ?? null,
        name: 'Upcoming',
        category: 'normal',
      })
      .returning(),
  );
  if (options.teamEraIds.length > 0) {
    await db.insert(matchTeams).values(
      options.teamEraIds.map((teamEraId) => ({
        matchId: match.id,
        teamEraId,
      })),
    );
  }
  return match.id;
}
