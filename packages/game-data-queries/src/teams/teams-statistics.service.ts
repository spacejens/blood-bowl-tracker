import type { Db } from '@blood-bowl-tracker/db';
import {
  and,
  competitions,
  competitionTeams,
  count,
  countDistinct,
  DB,
  desc,
  eq,
  eras,
  isPlayed,
  matches,
  matchTeams,
  players,
  positions,
  teamEras,
  teams,
} from '@blood-bowl-tracker/db';
import type { MatchCategory } from '@blood-bowl-tracker/domain-enums';
import type { FactScope } from '@blood-bowl-tracker/game-data';
import {
  CASUALTY_CAUSED_TYPES,
  CASUALTY_SUFFERED_TYPES,
  COMPLETION_TYPES,
  DEATH_CAUSED_TYPES,
  DEATH_SUFFERED_TYPES,
  DEFLECTION_TYPES,
  FOUL_TYPES,
  INTERCEPTION_TYPES,
  LASTING_INJURY_SUFFERED_TYPES,
  SENT_OFF_TYPES,
  SERIOUS_INJURY_CAUSED_TYPES,
  SERIOUS_INJURY_SUFFERED_TYPES,
  TOUCHDOWN_TYPES,
} from '@blood-bowl-tracker/game-data';
import { Inject, Injectable } from '@nestjs/common';

import { PlayersQueriesService } from '../players/players-queries.service';
import { FoulsSufferedCountsService } from '../shared/fouls-suffered-counts.service';
import { MatchEventCountsService } from '../shared/match-event-counts.service';
import { MatchOutcomeCountsService } from '../shared/match-outcome-counts.service';
import type { TeamTopPlayer } from '../shared/team-top-player';
import { TrophyAwardCountsService } from '../shared/trophy-award-counts.service';

@Injectable()
export class TeamsStatisticsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly foulsSufferedCounts: FoulsSufferedCountsService,
    private readonly matchEventCounts: MatchEventCountsService,
    private readonly matchOutcomeCounts: MatchOutcomeCountsService,
    private readonly players: PlayersQueriesService,
    private readonly trophyAwardCounts: TrophyAwardCountsService,
  ) {}

  /**
   * One team's top players by career SPP total. Thin delegation: the query
   * itself lives on PlayersQueriesService next to the league-wide SPP ranking it
   * mirrors, so both stay consistent about which column they read and which
   * players they exclude.
   */
  getTopPlayersByTotalSpp(
    teamId: number,
    limit: number,
  ): Promise<TeamTopPlayer[]> {
    return this.players.topPlayersByTotalSppForTeam(teamId, limit);
  }

  async countMatchesPlayedByTeam(
    scope: FactScope,
    limit: number,
  ): Promise<{ teamId: number; name: string; count: number }[]> {
    return this.db
      .select({
        teamId: teams.id,
        name: teams.name,
        count: countDistinct(matches.id),
      })
      .from(matches)
      .innerJoin(matchTeams, eq(matchTeams.matchId, matches.id))
      .innerJoin(teamEras, eq(teamEras.id, matchTeams.teamEraId))
      .innerJoin(eras, eq(eras.id, teamEras.eraId))
      .innerJoin(teams, eq(teams.id, teamEras.teamId))
      .where(
        and(
          isPlayed(matches),
          scope.leagueId === undefined
            ? undefined
            : eq(eras.leagueId, scope.leagueId),
          scope.eraId === undefined
            ? undefined
            : eq(teamEras.eraId, scope.eraId),
          scope.category === undefined
            ? undefined
            : eq(matches.category, scope.category),
        ),
      )
      .groupBy(teams.id, teams.name)
      .orderBy(desc(countDistinct(matches.id)))
      .limit(limit);
  }

  /**
   * The won/lost/drawn siblings of `countMatchesPlayedByTeam`: the same
   * league/era/match-category scope, narrowed to matches with the given
   * outcome for this team's side. See `MatchOutcomeCountsService`.
   */
  countMatchesWonByTeam(
    scope: FactScope,
    limit: number,
  ): Promise<{ teamId: number; name: string; count: number }[]> {
    return this.matchOutcomeCounts.countMatchesWithOutcomeByTeam({
      outcome: 'won',
      scope,
      limit,
    });
  }

  countMatchesLostByTeam(
    scope: FactScope,
    limit: number,
  ): Promise<{ teamId: number; name: string; count: number }[]> {
    return this.matchOutcomeCounts.countMatchesWithOutcomeByTeam({
      outcome: 'lost',
      scope,
      limit,
    });
  }

  countMatchesDrawnByTeam(
    scope: FactScope,
    limit: number,
  ): Promise<{ teamId: number; name: string; count: number }[]> {
    return this.matchOutcomeCounts.countMatchesWithOutcomeByTeam({
      outcome: 'drawn',
      scope,
      limit,
    });
  }

  async countCompetitionsByTeam(
    scope: FactScope,
    limit: number,
  ): Promise<{ teamId: number; name: string; count: number }[]> {
    const eraFilter = and(
      scope.leagueId === undefined
        ? undefined
        : eq(eras.leagueId, scope.leagueId),
      scope.eraId === undefined ? undefined : eq(teamEras.eraId, scope.eraId),
    );
    const base = this.db
      .select({
        teamId: teams.id,
        name: teams.name,
        count: countDistinct(competitions.id),
      })
      .from(competitions)
      .innerJoin(
        competitionTeams,
        eq(competitionTeams.competitionId, competitions.id),
      )
      .innerJoin(teamEras, eq(teamEras.id, competitionTeams.teamEraId))
      .innerJoin(eras, eq(eras.id, teamEras.eraId))
      .innerJoin(teams, eq(teams.id, teamEras.teamId));
    if (scope.category === undefined) {
      return base
        .where(eraFilter)
        .groupBy(teams.id, teams.name)
        .orderBy(desc(countDistinct(competitions.id)))
        .limit(limit);
    }
    return base
      .innerJoin(matchTeams, eq(matchTeams.teamEraId, teamEras.id))
      .innerJoin(
        matches,
        and(
          eq(matches.id, matchTeams.matchId),
          eq(matches.competitionId, competitions.id),
          eq(matches.category, scope.category),
          isPlayed(matches),
        ),
      )
      .where(eraFilter)
      .groupBy(teams.id, teams.name)
      .orderBy(desc(countDistinct(competitions.id)))
      .limit(limit);
  }

  async countErasByTeam(
    limit: number,
  ): Promise<{ teamId: number; name: string; count: number }[]> {
    return this.db
      .select({
        teamId: teams.id,
        name: teams.name,
        count: countDistinct(teamEras.eraId),
      })
      .from(teamEras)
      .innerJoin(teams, eq(teams.id, teamEras.teamId))
      .groupBy(teams.id, teams.name)
      .orderBy(desc(countDistinct(teamEras.eraId)))
      .limit(limit);
  }

  /**
   * Teams ranked by how many players they have had: every player row of the
   * team whatever its status, so dead, retired and departed players count
   * too. Journeymen (temporary fill-ins) and star players (hired for a match,
   * not part of the team) are left out. A player row has no competition or
   * match, so only the league and era scopes apply; unscoped, a team's
   * players across all its eras are summed.
   */
  async countPlayersByTeam(
    scope: FactScope,
    limit: number,
  ): Promise<{ teamId: number; name: string; count: number }[]> {
    return this.db
      .select({
        teamId: teams.id,
        name: teams.name,
        count: count(players.id),
      })
      .from(players)
      .innerJoin(positions, eq(positions.id, players.positionId))
      .innerJoin(teamEras, eq(teamEras.id, players.teamEraId))
      .innerJoin(eras, eq(eras.id, teamEras.eraId))
      .innerJoin(teams, eq(teams.id, teamEras.teamId))
      .where(
        and(
          eq(players.isJourneyman, false),
          eq(positions.isStarPlayer, false),
          scope.leagueId === undefined
            ? undefined
            : eq(eras.leagueId, scope.leagueId),
          scope.eraId === undefined
            ? undefined
            : eq(teamEras.eraId, scope.eraId),
        ),
      )
      .groupBy(teams.id, teams.name)
      .orderBy(desc(count(players.id)))
      .limit(limit);
  }

  /**
   * Teams ranked by how many trophies they have won. The query lives on
   * TrophyAwardCountsService, shared with the coach-grouped count behind
   * `coach.toplist.trophies.won`, so the two rankings agree by construction.
   */
  countTrophiesByTeam(
    scope: FactScope,
    limit: number,
  ): Promise<{ teamId: number; name: string; count: number }[]> {
    return this.trophyAwardCounts.countTrophiesByTeam(scope, limit);
  }

  countTouchdownsScoredByTeam(
    scope: FactScope,
    limit: number,
  ): Promise<{ teamId: number; name: string; count: number }[]> {
    return this.matchEventCounts.countMatchEventsByTeam({
      selector: { role: 'acting', types: TOUCHDOWN_TYPES },
      scope,
      limit,
    });
  }

  countCompletionsByTeam(
    scope: FactScope,
    limit: number,
  ): Promise<{ teamId: number; name: string; count: number }[]> {
    return this.matchEventCounts.countMatchEventsByTeam({
      selector: { role: 'acting', types: COMPLETION_TYPES },
      scope,
      limit,
    });
  }

  countInterceptionsByTeam(
    scope: FactScope,
    limit: number,
  ): Promise<{ teamId: number; name: string; count: number }[]> {
    return this.matchEventCounts.countMatchEventsByTeam({
      selector: { role: 'acting', types: INTERCEPTION_TYPES },
      scope,
      limit,
    });
  }

  countDeflectionsByTeam(
    scope: FactScope,
    limit: number,
  ): Promise<{ teamId: number; name: string; count: number }[]> {
    return this.matchEventCounts.countMatchEventsByTeam({
      selector: { role: 'acting', types: DEFLECTION_TYPES },
      scope,
      limit,
    });
  }

  countCasualtiesCausedByTeam(
    scope: FactScope,
    limit: number,
  ): Promise<{ teamId: number; name: string; count: number }[]> {
    return this.matchEventCounts.countMatchEventsByTeam({
      selector: { role: 'acting', types: CASUALTY_CAUSED_TYPES },
      scope,
      limit,
    });
  }

  countSeriousInjuriesCausedByTeam(
    scope: FactScope,
    limit: number,
  ): Promise<{ teamId: number; name: string; count: number }[]> {
    return this.matchEventCounts.countMatchEventsByTeam({
      selector: { role: 'acting', types: SERIOUS_INJURY_CAUSED_TYPES },
      scope,
      limit,
    });
  }

  /**
   * Lasting injuries the team's players inflicted: a casualty-severity action
   * whose own row carries a lasting consequence. A foul does not count, as
   * for the other caused facts, and a consequence-only row has no causer, so
   * it counts for no team.
   */
  countLastingInjuriesCausedByTeam(
    scope: FactScope,
    limit: number,
  ): Promise<{ teamId: number; name: string; count: number }[]> {
    return this.matchEventCounts.countMatchEventsByTeam({
      selector: {
        role: 'acting',
        types: CASUALTY_CAUSED_TYPES,
        consequenceTypes: LASTING_INJURY_SUFFERED_TYPES,
      },
      scope,
      limit,
    });
  }

  countDeathsCausedByTeam(
    scope: FactScope,
    limit: number,
  ): Promise<{ teamId: number; name: string; count: number }[]> {
    return this.matchEventCounts.countMatchEventsByTeam({
      selector: { role: 'acting', types: DEATH_CAUSED_TYPES },
      scope,
      limit,
    });
  }

  countFoulsCommittedByTeam(
    scope: FactScope,
    limit: number,
  ): Promise<{ teamId: number; name: string; count: number }[]> {
    return this.matchEventCounts.countMatchEventsByTeam({
      selector: { role: 'acting', types: FOUL_TYPES },
      scope,
      limit,
    });
  }

  /**
   * Fouls committed against the team. FoulsSufferedCountsService works out
   * the suffering side, which most foul events do not record.
   */
  countFoulsSufferedByTeam(
    scope: FactScope,
    limit: number,
  ): Promise<{ teamId: number; name: string; count: number }[]> {
    return this.foulsSufferedCounts.countByTeam(scope, limit);
  }

  countTimesSentOffByTeam(
    scope: FactScope,
    limit: number,
  ): Promise<{ teamId: number; name: string; count: number }[]> {
    return this.matchEventCounts.countMatchEventsByTeam({
      selector: { role: 'consequence', types: SENT_OFF_TYPES },
      scope,
      limit,
    });
  }

  countCasualtiesSufferedByTeam(
    scope: FactScope,
    limit: number,
  ): Promise<{ teamId: number; name: string; count: number }[]> {
    return this.matchEventCounts.countMatchEventsByTeam({
      selector: { role: 'consequence', types: CASUALTY_SUFFERED_TYPES },
      scope,
      limit,
    });
  }

  countSeriousInjuriesSufferedByTeam(
    scope: FactScope,
    limit: number,
  ): Promise<{ teamId: number; name: string; count: number }[]> {
    return this.matchEventCounts.countMatchEventsByTeam({
      selector: { role: 'consequence', types: SERIOUS_INJURY_SUFFERED_TYPES },
      scope,
      limit,
    });
  }

  countLastingInjuriesSufferedByTeam(
    scope: FactScope,
    limit: number,
  ): Promise<{ teamId: number; name: string; count: number }[]> {
    return this.matchEventCounts.countMatchEventsByTeam({
      selector: { role: 'consequence', types: LASTING_INJURY_SUFFERED_TYPES },
      scope,
      limit,
    });
  }

  countDeathsSufferedByTeam(
    scope: FactScope,
    limit: number,
  ): Promise<{ teamId: number; name: string; count: number }[]> {
    return this.matchEventCounts.countMatchEventsByTeam({
      selector: { role: 'consequence', types: DEATH_SUFFERED_TYPES },
      scope,
      limit,
    });
  }

  sumExpensiveMistakesByTeam(
    scope: FactScope,
    limit: number,
  ): Promise<{ teamId: number; name: string; count: number }[]> {
    return this.matchEventCounts.sumExpensiveMistakesByTeam({ scope, limit });
  }

  listBiggestExpensiveMistakes(
    scope: FactScope,
    limit: number,
  ): Promise<
    {
      teamId: number;
      name: string;
      count: number;
      date: string;
      category: MatchCategory;
    }[]
  > {
    return this.matchEventCounts.listBiggestExpensiveMistakes({ scope, limit });
  }
}
