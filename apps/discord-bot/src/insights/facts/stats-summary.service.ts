import type { FactScope } from '@blood-bowl-tracker/game-data';
import { CompetitionsService } from '@blood-bowl-tracker/game-data';
import {
  CoachesQueriesService,
  CompetitionGroupsQueriesService,
  CompetitionsQueriesService,
  ErasQueriesService,
  ExternalSystemsQueriesService,
  KeywordsQueriesService,
  LeaguesQueriesService,
  MatchesQueriesService,
  PlayersQueriesService,
  PositionsQueriesService,
  RacesQueriesService,
  RulesSetsQueriesService,
  SkillsQueriesService,
  TeamsQueriesService,
  TrophiesQueriesService,
} from '@blood-bowl-tracker/game-data-queries';
import { Injectable } from '@nestjs/common';
import type { InteractionReplyOptions } from 'discord.js';

import { DatabaseTimeoutService } from '../../database-timeout.service';
import {
  STATS_SUMMARY_ALL_TIME_TIMEOUT_MESSAGE,
  STATS_SUMMARY_COMPETITION_NOT_FOUND_MESSAGE,
  STATS_SUMMARY_COMPETITION_TIMEOUT_MESSAGE,
  STATS_SUMMARY_ERA_TIMEOUT_MESSAGE,
  STATS_SUMMARY_LEAGUE_TIMEOUT_MESSAGE,
} from '../../error-messages';
import { NumberFormatterService } from '../../shared/number-formatter.service';

/**
 * The one description every stats view renders, in the one order. Leagues, eras
 * and competitions arrive pre-rendered because the era and competition views
 * state them as literals ("Leagues: 1") where the all-time view counts them,
 * and the competitions line folds in its seasons/cups breakdown.
 */
interface StatsSummaryValues {
  leagues: string;
  eras: string;
  externalSystems: number;
  rulesSets: number;
  races: number;
  positions: number;
  skills: number;
  keywords: number;
  coaches: number;
  competitions: string;
  /**
   * A plain number in every view: the competition view has exactly one group
   * (`competitions.competitionGroupId` is NOT NULL), so it passes the literal
   * 1 rather than querying for it.
   */
  competitionGroups: number;
  trophies: number;
  teams: number;
  players: number;
  matches: number;
  matchEvents: number;
}

/**
 * Result of the all-time view's `Promise.all` count query. Element order must
 * match that array exactly: leagues, externalSystems, rulesSets, races,
 * positions, skills, keywords, coaches, eras, competitions, seasons, cups,
 * competitionGroups, trophies, teams, players, matches, matchEvents.
 */
type AllTimeCounts = [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
];

/**
 * Result of the era view's `Promise.all` count query. Element order must match
 * that array exactly: externalSystems, races, positions, skills, keywords,
 * coaches, competitions, seasons, cups, competitionGroups, trophies, teams,
 * players, matches, matchEvents, rulesSetNames.
 */
type EraCounts = [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  string[],
];

/**
 * Result of the competition view's `Promise.all` count query. Element order
 * must match that array exactly: externalSystems, races, positions, skills,
 * keywords, coaches, trophies, teams, players, matches, matchEvents,
 * rulesSetNames.
 */
type CompetitionCounts = [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  string[],
];

/**
 * Result of the league view's `Promise.all` count query. Element order must
 * match that array exactly: eraCount, externalSystems, races, positions,
 * skills, keywords, coaches, competitions, seasons, cups, competitionGroups,
 * trophies, teams, players, matches, matchEvents, rulesSetNames.
 */
type LeagueCounts = [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  string[],
];

@Injectable()
export class StatsSummaryFactsService {
  constructor(
    private readonly leaguesQueries: LeaguesQueriesService,
    private readonly externalSystemsQueries: ExternalSystemsQueriesService,
    private readonly rulesSetsQueries: RulesSetsQueriesService,
    private readonly racesQueries: RacesQueriesService,
    private readonly positionsQueries: PositionsQueriesService,
    private readonly skillsQueries: SkillsQueriesService,
    private readonly keywordsQueries: KeywordsQueriesService,
    private readonly coachesQueries: CoachesQueriesService,
    private readonly erasQueries: ErasQueriesService,
    private readonly competitions: CompetitionsService,
    private readonly competitionsQueries: CompetitionsQueriesService,
    private readonly competitionGroupsQueries: CompetitionGroupsQueriesService,
    private readonly trophiesQueries: TrophiesQueriesService,
    private readonly teamsQueries: TeamsQueriesService,
    private readonly playersQueries: PlayersQueriesService,
    private readonly matchesQueries: MatchesQueriesService,
    private readonly databaseTimeout: DatabaseTimeoutService,
    private readonly numbers: NumberFormatterService,
  ) {}

  /** `12 (8 seasons, 4 cups)`, with each noun agreeing with its number. */
  private competitionsLine(
    total: number,
    seasons: number,
    cups: number,
  ): string {
    return `${this.numbers.count(total)} (${this.numbers.counted(seasons, 'season')}, ${this.numbers.counted(cups, 'cup')})`;
  }

  async resolve(scope: FactScope): Promise<string | InteractionReplyOptions> {
    if (scope.leagueId !== undefined) {
      return this.resolveLeagueStats(scope.leagueId);
    }
    if (scope.competitionId !== undefined) {
      return this.resolveCompetitionStats(scope.competitionId);
    }
    return scope.eraId === undefined
      ? this.resolveAllTimeStats()
      : this.resolveEraStats(scope.eraId);
  }

  private statsSummaryEmbed(
    values: StatsSummaryValues,
  ): InteractionReplyOptions {
    const description = [
      `Leagues: ${values.leagues}`,
      `Eras: ${values.eras}`,
      `External systems: ${this.numbers.count(values.externalSystems)}`,
      `Rules sets: ${this.numbers.count(values.rulesSets)}`,
      `Races: ${this.numbers.count(values.races)}`,
      `Positions: ${this.numbers.count(values.positions)}`,
      `Skills: ${this.numbers.count(values.skills)}`,
      `Keywords: ${this.numbers.count(values.keywords)}`,
      `Coaches: ${this.numbers.count(values.coaches)}`,
      `Competitions: ${values.competitions}`,
      `Competition groups: ${this.numbers.count(values.competitionGroups)}`,
      `Trophies: ${this.numbers.count(values.trophies)}`,
      `Teams: ${this.numbers.count(values.teams)}`,
      `Players: ${this.numbers.count(values.players)}`,
      `Matches: ${this.numbers.count(values.matches)}`,
      `Match events: ${this.numbers.count(values.matchEvents)}`,
    ].join('\n');

    return { embeds: [{ title: 'Statistics', description }] };
  }

  private async resolveAllTimeStats(): Promise<
    string | InteractionReplyOptions
  > {
    const counts = await this.databaseTimeout.run<AllTimeCounts | null>(
      Promise.all([
        this.leaguesQueries.countAll(),
        this.externalSystemsQueries.countAll(),
        this.rulesSetsQueries.countAll(),
        this.racesQueries.countAll(),
        this.positionsQueries.countAll(),
        this.skillsQueries.countAll(),
        this.keywordsQueries.countAll(),
        this.coachesQueries.countAll(),
        this.erasQueries.countAll(),
        this.competitionsQueries.countAll(),
        this.competitionsQueries.countByType('season'),
        this.competitionsQueries.countByType('cup'),
        this.competitionGroupsQueries.countAll(),
        this.trophiesQueries.countAll(),
        this.teamsQueries.countAll(),
        this.playersQueries.countAll(),
        this.matchesQueries.countAll(),
        this.matchesQueries.countMatchEvents(),
      ]),
      null,
    );
    if (counts === null) {
      return STATS_SUMMARY_ALL_TIME_TIMEOUT_MESSAGE;
    }
    const [
      leagues,
      externalSystems,
      rulesSets,
      races,
      positions,
      skills,
      keywords,
      coaches,
      eras,
      competitions,
      seasons,
      cups,
      competitionGroups,
      trophies,
      teams,
      players,
      matches,
      matchEvents,
    ] = counts;

    return this.statsSummaryEmbed({
      leagues: this.numbers.count(leagues),
      eras: this.numbers.count(eras),
      externalSystems,
      rulesSets,
      races,
      positions,
      skills,
      keywords,
      coaches,
      competitions: this.competitionsLine(competitions, seasons, cups),
      competitionGroups,
      trophies,
      teams,
      players,
      matches,
      matchEvents,
    });
  }

  private async resolveEraStats(
    eraId: number,
  ): Promise<string | InteractionReplyOptions> {
    const counts = await this.databaseTimeout.run<EraCounts | null>(
      Promise.all([
        this.externalSystemsQueries.countByEra(eraId),
        this.racesQueries.countByEra(eraId),
        this.positionsQueries.countByEra(eraId),
        this.skillsQueries.countByEra(eraId),
        this.keywordsQueries.countByEra(eraId),
        this.coachesQueries.countByEra(eraId),
        this.competitionsQueries.countByEra(eraId),
        this.competitionsQueries.countByType('season', eraId),
        this.competitionsQueries.countByType('cup', eraId),
        this.competitionGroupsQueries.countByEra(eraId),
        this.trophiesQueries.countByEra(eraId),
        this.teamsQueries.countByEra(eraId),
        this.playersQueries.countByEra(eraId),
        this.matchesQueries.countByEra(eraId),
        this.matchesQueries.countMatchEventsByEra(eraId),
        this.erasQueries.getRulesSetNames(eraId),
      ]),
      null,
    );
    if (counts === null) {
      return STATS_SUMMARY_ERA_TIMEOUT_MESSAGE;
    }
    const [
      externalSystems,
      races,
      positions,
      skills,
      keywords,
      coaches,
      competitions,
      seasons,
      cups,
      competitionGroups,
      trophies,
      teams,
      players,
      matches,
      matchEvents,
      rulesSetNames,
    ] = counts;

    return this.statsSummaryEmbed({
      leagues: '1',
      eras: '1',
      externalSystems,
      rulesSets: rulesSetNames.length,
      races,
      positions,
      skills,
      keywords,
      coaches,
      competitions: this.competitionsLine(competitions, seasons, cups),
      competitionGroups,
      trophies,
      teams,
      players,
      matches,
      matchEvents,
    });
  }

  private async resolveCompetitionStats(
    competitionId: number,
  ): Promise<string | InteractionReplyOptions> {
    const competition = await this.competitions.findById(competitionId);
    if (competition === undefined) {
      return STATS_SUMMARY_COMPETITION_NOT_FOUND_MESSAGE;
    }
    const counts = await this.databaseTimeout.run<CompetitionCounts | null>(
      Promise.all([
        this.externalSystemsQueries.countByCompetition(competitionId),
        this.racesQueries.countByCompetition(competitionId),
        this.positionsQueries.countByCompetition(competitionId),
        this.skillsQueries.countByCompetition(competitionId),
        this.keywordsQueries.countByCompetition(competitionId),
        this.coachesQueries.countByCompetition(competitionId),
        this.trophiesQueries.countByCompetition(competitionId),
        this.teamsQueries.countByCompetition(competitionId),
        this.playersQueries.countByCompetition(competitionId),
        this.matchesQueries.countByCompetition(competitionId),
        this.matchesQueries.countMatchEventsByCompetition(competitionId),
        this.erasQueries.getRulesSetNames(competition.eraId),
      ]),
      null,
    );
    if (counts === null) {
      return STATS_SUMMARY_COMPETITION_TIMEOUT_MESSAGE;
    }
    const [
      externalSystems,
      races,
      positions,
      skills,
      keywords,
      coaches,
      trophies,
      teams,
      players,
      matches,
      matchEvents,
      rulesSetNames,
    ] = counts;

    const seasons = competition.type === 'season' ? 1 : 0;
    const cups = competition.type === 'cup' ? 1 : 0;

    return this.statsSummaryEmbed({
      leagues: '1',
      eras: '1',
      externalSystems,
      rulesSets: rulesSetNames.length,
      races,
      positions,
      skills,
      keywords,
      coaches,
      competitions: this.competitionsLine(1, seasons, cups),
      // A competition belongs to exactly one group, so this is a literal for
      // the same reason `leagues` and `eras` are above.
      competitionGroups: 1,
      trophies,
      teams,
      players,
      matches,
      matchEvents,
    });
  }

  private async resolveLeagueStats(
    leagueId: number,
  ): Promise<string | InteractionReplyOptions> {
    const counts = await this.databaseTimeout.run<LeagueCounts | null>(
      Promise.all([
        this.erasQueries.countByLeague(leagueId),
        this.externalSystemsQueries.countByLeague(leagueId),
        this.racesQueries.countByLeague(leagueId),
        this.positionsQueries.countByLeague(leagueId),
        this.skillsQueries.countByLeague(leagueId),
        this.keywordsQueries.countByLeague(leagueId),
        this.coachesQueries.countByLeague(leagueId),
        this.competitionsQueries.countByLeague(leagueId),
        this.competitionsQueries.countByType('season', undefined, leagueId),
        this.competitionsQueries.countByType('cup', undefined, leagueId),
        this.competitionGroupsQueries.countByLeague(leagueId),
        this.trophiesQueries.countByLeague(leagueId),
        this.teamsQueries.countByLeague(leagueId),
        this.playersQueries.countByLeague(leagueId),
        this.matchesQueries.countByLeague(leagueId),
        this.matchesQueries.countMatchEventsByLeague(leagueId),
        this.erasQueries.getRulesSetNamesByLeague(leagueId),
      ]),
      null,
    );
    if (counts === null) {
      return STATS_SUMMARY_LEAGUE_TIMEOUT_MESSAGE;
    }
    const [
      eraCount,
      externalSystems,
      races,
      positions,
      skills,
      keywords,
      coaches,
      competitions,
      seasons,
      cups,
      competitionGroups,
      trophies,
      teams,
      players,
      matches,
      matchEvents,
      rulesSetNames,
    ] = counts;

    return this.statsSummaryEmbed({
      leagues: '1',
      eras: this.numbers.count(eraCount),
      externalSystems,
      rulesSets: rulesSetNames.length,
      races,
      positions,
      skills,
      keywords,
      coaches,
      competitions: this.competitionsLine(competitions, seasons, cups),
      competitionGroups,
      trophies,
      teams,
      players,
      matches,
      matchEvents,
    });
  }
}
