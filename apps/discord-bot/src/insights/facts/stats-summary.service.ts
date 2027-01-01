import type { FactScope } from '@blood-bowl-tracker/game-data';
import {
  CompetitionsService,
  FACT_SCOPE_ALL_TIME,
} from '@blood-bowl-tracker/game-data';
import type {
  MatchStatusCounts,
  NominationCounts,
} from '@blood-bowl-tracker/game-data-queries';
import {
  CoachesQueriesService,
  CompetitionGroupsQueriesService,
  CompetitionsQueriesService,
  ErasQueriesService,
  ExternalSystemsQueriesService,
  KeywordsQueriesService,
  LeaguesQueriesService,
  MatchesQueriesService,
  NominationsQueriesService,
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
  nominations: NominationCounts;
  teams: number;
  players: number;
  matches: MatchStatusCounts;
  matchEvents: number;
}

/** The counts every view queries for its own scope. */
interface ScopedCounts {
  externalSystems: number;
  races: number;
  positions: number;
  skills: number;
  keywords: number;
  coaches: number;
  trophies: number;
  nominations: NominationCounts;
  teams: number;
  players: number;
  matches: MatchStatusCounts;
  matchEvents: number;
}

/** What the views spanning more than one competition count on top. */
interface CompetitionTrackCounts extends ScopedCounts {
  competitions: number;
  seasons: number;
  cups: number;
  competitionGroups: number;
}

interface AllTimeCounts extends CompetitionTrackCounts {
  leagues: number;
  eras: number;
  rulesSets: number;
}

interface EraCounts extends CompetitionTrackCounts {
  rulesSetNames: string[];
}

interface LeagueCounts extends EraCounts {
  eras: number;
}

interface CompetitionCounts extends ScopedCounts {
  rulesSetNames: string[];
}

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
    private readonly nominationsQueries: NominationsQueriesService,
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

  /** `12 (8 by users, 4 by the bot)`. */
  private nominationsLine({ byUsers, byBot }: NominationCounts): string {
    return `${this.numbers.count(byUsers + byBot)} (${this.numbers.count(byUsers)} by users, ${this.numbers.count(byBot)} by the bot)`;
  }

  /** `12 (2 planned, 1 scheduled, 9 played)`. */
  private matchesLine({
    planned,
    scheduled,
    played,
  }: MatchStatusCounts): string {
    return `${this.numbers.count(planned + scheduled + played)} (${this.numbers.count(planned)} planned, ${this.numbers.count(scheduled)} scheduled, ${this.numbers.count(played)} played)`;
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
      `Season MVP nominations: ${this.nominationsLine(values.nominations)}`,
      `Teams: ${this.numbers.count(values.teams)}`,
      `Players: ${this.numbers.count(values.players)}`,
      `Matches: ${this.matchesLine(values.matches)}`,
      `Match events: ${this.numbers.count(values.matchEvents)}`,
    ].join('\n');

    return { embeds: [{ title: 'Statistics', description }] };
  }

  private async queryAllTimeCounts(): Promise<AllTimeCounts> {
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
      nominations,
      teams,
      players,
      matches,
      matchEvents,
    ] = await Promise.all([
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
      this.nominationsQueries.countByNominator(),
      this.teamsQueries.countAll(),
      this.playersQueries.countAll(),
      this.matchesQueries.countByStatus(FACT_SCOPE_ALL_TIME),
      this.matchesQueries.countMatchEvents(),
    ]);
    return {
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
      nominations,
      teams,
      players,
      matches,
      matchEvents,
    };
  }

  private async resolveAllTimeStats(): Promise<
    string | InteractionReplyOptions
  > {
    const counts = await this.databaseTimeout.run<AllTimeCounts | null>(
      this.queryAllTimeCounts(),
      null,
    );
    if (counts === null) {
      return STATS_SUMMARY_ALL_TIME_TIMEOUT_MESSAGE;
    }

    return this.statsSummaryEmbed({
      ...counts,
      leagues: this.numbers.count(counts.leagues),
      eras: this.numbers.count(counts.eras),
      competitions: this.competitionsLine(
        counts.competitions,
        counts.seasons,
        counts.cups,
      ),
    });
  }

  private async queryEraCounts(eraId: number): Promise<EraCounts> {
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
      nominations,
      teams,
      players,
      matches,
      matchEvents,
      rulesSetNames,
    ] = await Promise.all([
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
      this.nominationsQueries.countByNominator({ eraId }),
      this.teamsQueries.countByEra(eraId),
      this.playersQueries.countByEra(eraId),
      this.matchesQueries.countByStatus({ eraId }),
      this.matchesQueries.countMatchEventsByEra(eraId),
      this.erasQueries.getRulesSetNames(eraId),
    ]);
    return {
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
      nominations,
      teams,
      players,
      matches,
      matchEvents,
      rulesSetNames,
    };
  }

  private async resolveEraStats(
    eraId: number,
  ): Promise<string | InteractionReplyOptions> {
    const counts = await this.databaseTimeout.run<EraCounts | null>(
      this.queryEraCounts(eraId),
      null,
    );
    if (counts === null) {
      return STATS_SUMMARY_ERA_TIMEOUT_MESSAGE;
    }

    return this.statsSummaryEmbed({
      ...counts,
      leagues: '1',
      eras: '1',
      rulesSets: counts.rulesSetNames.length,
      competitions: this.competitionsLine(
        counts.competitions,
        counts.seasons,
        counts.cups,
      ),
    });
  }

  private async queryCompetitionCounts(competition: {
    id: number;
    eraId: number;
  }): Promise<CompetitionCounts> {
    const [
      externalSystems,
      races,
      positions,
      skills,
      keywords,
      coaches,
      trophies,
      nominations,
      teams,
      players,
      matches,
      matchEvents,
      rulesSetNames,
    ] = await Promise.all([
      this.externalSystemsQueries.countByCompetition(competition.id),
      this.racesQueries.countByCompetition(competition.id),
      this.positionsQueries.countByCompetition(competition.id),
      this.skillsQueries.countByCompetition(competition.id),
      this.keywordsQueries.countByCompetition(competition.id),
      this.coachesQueries.countByCompetition(competition.id),
      this.trophiesQueries.countByCompetition(competition.id),
      this.nominationsQueries.countByNominator({
        competitionId: competition.id,
      }),
      this.teamsQueries.countByCompetition(competition.id),
      this.playersQueries.countByCompetition(competition.id),
      this.matchesQueries.countByStatus({ competitionId: competition.id }),
      this.matchesQueries.countMatchEventsByCompetition(competition.id),
      this.erasQueries.getRulesSetNames(competition.eraId),
    ]);
    return {
      externalSystems,
      races,
      positions,
      skills,
      keywords,
      coaches,
      trophies,
      nominations,
      teams,
      players,
      matches,
      matchEvents,
      rulesSetNames,
    };
  }

  private async resolveCompetitionStats(
    competitionId: number,
  ): Promise<string | InteractionReplyOptions> {
    const competition = await this.competitions.findById(competitionId);
    if (competition === undefined) {
      return STATS_SUMMARY_COMPETITION_NOT_FOUND_MESSAGE;
    }
    const counts = await this.databaseTimeout.run<CompetitionCounts | null>(
      this.queryCompetitionCounts({
        id: competitionId,
        eraId: competition.eraId,
      }),
      null,
    );
    if (counts === null) {
      return STATS_SUMMARY_COMPETITION_TIMEOUT_MESSAGE;
    }

    const seasons = competition.type === 'season' ? 1 : 0;
    const cups = competition.type === 'cup' ? 1 : 0;

    return this.statsSummaryEmbed({
      ...counts,
      leagues: '1',
      eras: '1',
      rulesSets: counts.rulesSetNames.length,
      competitions: this.competitionsLine(1, seasons, cups),
      // A competition belongs to exactly one group, so this is a literal for
      // the same reason `leagues` and `eras` are above.
      competitionGroups: 1,
    });
  }

  private async queryLeagueCounts(leagueId: number): Promise<LeagueCounts> {
    const [
      eras,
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
      nominations,
      teams,
      players,
      matches,
      matchEvents,
      rulesSetNames,
    ] = await Promise.all([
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
      this.nominationsQueries.countByNominator({ leagueId }),
      this.teamsQueries.countByLeague(leagueId),
      this.playersQueries.countByLeague(leagueId),
      this.matchesQueries.countByStatus({ leagueId }),
      this.matchesQueries.countMatchEventsByLeague(leagueId),
      this.erasQueries.getRulesSetNamesByLeague(leagueId),
    ]);
    return {
      eras,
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
      nominations,
      teams,
      players,
      matches,
      matchEvents,
      rulesSetNames,
    };
  }

  private async resolveLeagueStats(
    leagueId: number,
  ): Promise<string | InteractionReplyOptions> {
    const counts = await this.databaseTimeout.run<LeagueCounts | null>(
      this.queryLeagueCounts(leagueId),
      null,
    );
    if (counts === null) {
      return STATS_SUMMARY_LEAGUE_TIMEOUT_MESSAGE;
    }

    return this.statsSummaryEmbed({
      ...counts,
      leagues: '1',
      eras: this.numbers.count(counts.eras),
      rulesSets: counts.rulesSetNames.length,
      competitions: this.competitionsLine(
        counts.competitions,
        counts.seasons,
        counts.cups,
      ),
    });
  }
}
