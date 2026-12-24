import type { Db, SQL } from '@blood-bowl-tracker/db';
import {
  alias,
  and,
  coaches,
  count,
  DB,
  desc,
  eq,
  eras,
  inArray,
  isNull,
  isPlayed,
  matches,
  matchEvents,
  matchTeams,
  ne,
  or,
  players,
  sql,
  teamEras,
  teams,
} from '@blood-bowl-tracker/db';
import type { FactScope } from '@blood-bowl-tracker/game-data';
import {
  FOUL_TYPES,
  MatchScopeFilterService,
} from '@blood-bowl-tracker/game-data';
import { Inject, Injectable } from '@nestjs/common';

/** Every side of a foul's match, for counting how many sides it had. */
const matchSides = alias(matchTeams, 'match_sides');

/**
 * Fouls counted by the side that suffered them. Separate from
 * MatchEventCountsService because every count there credits a side the event
 * row names, while a foul that hurt nobody usually names only the fouler, so
 * the suffering side has to be worked out here.
 */
@Injectable()
export class FoulsSufferedCountsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly matchScopeFilter: MatchScopeFilterService,
  ) {}

  /**
   * The join condition picking the `match_teams` row that suffered a foul. It
   * needs `players` left-joined on the event's consequence player. The first
   * case that applies decides:
   *
   * 1. the event records the suffering team: that team;
   * 2. it records only the suffering player: that player's team in the match;
   * 3. it records neither, and the match has exactly two sides: the side that
   *    did not commit the foul.
   *
   * Anything else matches no row, so the foul is not counted: with more than
   * two sides the victim is unknown, and with no acting team recorded there is
   * no "other side" (`<>` against NULL is never true). The cases exclude each
   * other and each matches at most one side, so no foul counts twice.
   */
  private sufferingSide(): SQL | undefined {
    return and(
      eq(matchTeams.matchId, matchEvents.matchId),
      or(
        eq(matchTeams.id, matchEvents.consequenceMatchTeamId),
        and(
          isNull(matchEvents.consequenceMatchTeamId),
          eq(matchTeams.teamEraId, players.teamEraId),
        ),
        and(
          isNull(matchEvents.consequenceMatchTeamId),
          isNull(matchEvents.consequencePlayerId),
          ne(matchTeams.id, matchEvents.actingMatchTeamId),
          sql`(select count(*) from ${matchTeams} as ${matchSides} where ${matchSides.matchId} = ${matchEvents.matchId}) = 2`,
        ),
      ),
    );
  }

  /** Fouls suffered per team, most first. */
  async countByTeam(
    scope: FactScope,
    limit: number,
  ): Promise<{ teamId: number; name: string; count: number }[]> {
    return this.db
      .select({
        teamId: teams.id,
        name: teams.name,
        count: count(matchEvents.id),
      })
      .from(matchEvents)
      .innerJoin(matches, eq(matches.id, matchEvents.matchId))
      .leftJoin(players, eq(players.id, matchEvents.consequencePlayerId))
      .innerJoin(matchTeams, this.sufferingSide())
      .innerJoin(teamEras, eq(teamEras.id, matchTeams.teamEraId))
      .innerJoin(eras, eq(eras.id, teamEras.eraId))
      .innerJoin(teams, eq(teams.id, teamEras.teamId))
      .where(
        and(
          isPlayed(matches),
          inArray(matchEvents.actionType, FOUL_TYPES),
          this.matchScopeFilter.build(scope),
        ),
      )
      .groupBy(teams.id, teams.name)
      .orderBy(desc(count(matchEvents.id)))
      .limit(limit);
  }

  /** Fouls suffered per coach, summed over every team they have coached. */
  async countByCoach(
    scope: FactScope,
    limit: number,
  ): Promise<{ coachId: number; name: string; count: number }[]> {
    return this.db
      .select({
        coachId: coaches.id,
        name: coaches.name,
        count: count(matchEvents.id),
      })
      .from(matchEvents)
      .innerJoin(matches, eq(matches.id, matchEvents.matchId))
      .leftJoin(players, eq(players.id, matchEvents.consequencePlayerId))
      .innerJoin(matchTeams, this.sufferingSide())
      .innerJoin(teamEras, eq(teamEras.id, matchTeams.teamEraId))
      .innerJoin(eras, eq(eras.id, teamEras.eraId))
      .innerJoin(teams, eq(teams.id, teamEras.teamId))
      .innerJoin(coaches, eq(coaches.id, teams.coachId))
      .where(
        and(
          isPlayed(matches),
          inArray(matchEvents.actionType, FOUL_TYPES),
          this.matchScopeFilter.build(scope),
        ),
      )
      .groupBy(coaches.id, coaches.name)
      .orderBy(desc(count(matchEvents.id)))
      .limit(limit);
  }
}
