import type { FactScope } from '@blood-bowl-tracker/game-data';
import type { TeamAverageDirection } from '@blood-bowl-tracker/game-data-queries';
import {
  TeamAverageStatisticsService,
  TeamsStatisticsService,
} from '@blood-bowl-tracker/game-data-queries';
import { Injectable } from '@nestjs/common';
import type { InteractionReplyOptions } from 'discord.js';

import { TEAM_BUTTON_CUSTOM_ID_PREFIX } from '../../deepdive/button-custom-ids';
import {
  TEAM_TOPLIST_NO_DATA_MESSAGE,
  TEAM_TOPLIST_TIMEOUT_MESSAGE,
} from '../../error-messages';
import { NumberFormatterService } from '../../shared/number-formatter.service';
import type { EntityLink } from '../leaderboard.service';
import { LeaderboardService } from '../leaderboard.service';
import { TeamContextService } from '../team-context.service';
import type {
  ScopedCountMethods,
  ToplistResolver,
} from './toplist-factory.service';
import { ToplistFactoryService } from './toplist-factory.service';

/**
 * `countMatchesPlayedByTeam`, `countCompetitionsByTeam`, and `countErasByTeam`
 * take fewer parameters than the (eraId?, competitionId?) shape the factory
 * binds to, but a function accepting fewer optional parameters is still
 * assignable to one expecting more, so `ScopedCountMethods<TeamsStatisticsService>`
 * would otherwise include them too. Naming the 15 uniform methods explicitly
 * keeps those three out and still gets checked against `ScopedCountMethods`
 * via `satisfies` below, so a genuinely mismatched entry still fails to
 * compile.
 */
const _teamToplistMethods = [
  'countTouchdownsScoredByTeam',
  'countCompletionsByTeam',
  'countInterceptionsByTeam',
  'countDeflectionsByTeam',
  'countCasualtiesCausedByTeam',
  'countSeriousInjuriesCausedByTeam',
  'countLastingInjuriesCausedByTeam',
  'countDeathsCausedByTeam',
  'countFoulsCommittedByTeam',
  'countTimesSentOffByTeam',
  'countCasualtiesSufferedByTeam',
  'countSeriousInjuriesSufferedByTeam',
  'countLastingInjuriesSufferedByTeam',
  'countDeathsSufferedByTeam',
  'countTrophiesByTeam',
] as const satisfies readonly ScopedCountMethods<TeamsStatisticsService>[];
type TeamToplistMethod = (typeof _teamToplistMethods)[number];

/**
 * The row shape every team toplist renders. `contextSuffix` is optional so the
 * undecorated rows a `TeamsStatisticsService` count method returns are still assignable
 * here; `decorateTeamRows` fills it in before the rows reach the embed.
 */
type TeamToplistRow = {
  teamId: number;
  name: string;
  count: number;
  contextSuffix?: string;
};

/** The `TeamAverageStatisticsService` per-match average queries; they share one signature. */
type TeamAverageMethod =
  | 'averageTouchdownsScoredByTeam'
  | 'averageTouchdownsConcededByTeam'
  | 'averageCasualtiesCausedByTeam'
  | 'averageCasualtiesSufferedByTeam'
  | 'averageSeriousInjuriesCausedByTeam'
  | 'averageSeriousInjuriesSufferedByTeam'
  | 'averageLastingInjuriesCausedByTeam'
  | 'averageLastingInjuriesSufferedByTeam'
  | 'averageDeathsCausedByTeam'
  | 'averageDeathsSufferedByTeam'
  | 'averageMatchEventsByTeam';

@Injectable()
export class TeamToplistService {
  private readonly resolvers: Record<
    TeamToplistMethod,
    ToplistResolver<TeamsStatisticsService>
  >;

  private readonly teamLink: EntityLink<{ teamId: number }> = {
    customIdPrefix: TEAM_BUTTON_CUSTOM_ID_PREFIX,
    entityId: (row: { teamId: number }) => row.teamId,
  };

  constructor(
    private readonly statistics: TeamsStatisticsService,
    private readonly averages: TeamAverageStatisticsService,
    private readonly leaderboard: LeaderboardService,
    private readonly teamContext: TeamContextService,
    private readonly toplistFactory: ToplistFactoryService,
    private readonly numbers: NumberFormatterService,
  ) {
    this.resolvers = this.toplistFactory.makeResolvers<
      TeamToplistMethod,
      TeamsStatisticsService,
      TeamToplistRow
    >({
      titles: {
        countTouchdownsScoredByTeam: 'Teams by touchdowns scored',
        countCompletionsByTeam: 'Teams by completions',
        countInterceptionsByTeam: 'Teams by interceptions',
        countDeflectionsByTeam: 'Teams by deflections',
        countCasualtiesCausedByTeam: 'Teams by casualties inflicted',
        countSeriousInjuriesCausedByTeam: 'Teams by serious injuries inflicted',
        countLastingInjuriesCausedByTeam: 'Teams by lasting injuries inflicted',
        countDeathsCausedByTeam: 'Teams by opponents killed',
        countFoulsCommittedByTeam: 'Teams by fouls committed',
        countTimesSentOffByTeam: 'Teams by times sent off',
        countCasualtiesSufferedByTeam: 'Teams by casualties suffered',
        countSeriousInjuriesSufferedByTeam:
          'Teams by serious injuries suffered',
        countLastingInjuriesSufferedByTeam:
          'Teams by lasting injuries suffered',
        countDeathsSufferedByTeam: 'Teams by deaths suffered',
        countTrophiesByTeam: 'Teams by trophies won',
      },
      timeoutMessage: TEAM_TOPLIST_TIMEOUT_MESSAGE,
      noDataMessage: TEAM_TOPLIST_NO_DATA_MESSAGE,
      entityLink: this.teamLink,
      // No team toplist's context depends on its scope, so the second
      // (scope) parameter the hook supplies is deliberately ignored.
      decorateRows: (rows) => this.decorateTeamRows(rows),
      formatRow: (row) => this.formatTeamRow(row),
    });
  }

  /**
   * No team toplist is scoped to a single race or coach, so every one of them
   * shows both.
   */
  private decorateTeamRows(rows: TeamToplistRow[]): Promise<TeamToplistRow[]> {
    return this.teamContext.attachSuffixes(rows, (row) => row.teamId, {
      includeRace: true,
      includeCoach: true,
    });
  }

  private formatTeamRow(row: TeamToplistRow & { rank: number }): string {
    return `${row.rank}. ${row.name}${row.contextSuffix ?? ''} — ${this.numbers.count(row.count)}`;
  }

  resolveTouchdownsScored(scope: FactScope) {
    return this.resolvers.countTouchdownsScoredByTeam(this.statistics, scope);
  }

  resolveCompletions(scope: FactScope) {
    return this.resolvers.countCompletionsByTeam(this.statistics, scope);
  }

  resolveInterceptions(scope: FactScope) {
    return this.resolvers.countInterceptionsByTeam(this.statistics, scope);
  }

  resolveDeflections(scope: FactScope) {
    return this.resolvers.countDeflectionsByTeam(this.statistics, scope);
  }

  resolveCasualtiesCaused(scope: FactScope) {
    return this.resolvers.countCasualtiesCausedByTeam(this.statistics, scope);
  }

  resolveSeriousInjuriesCaused(scope: FactScope) {
    return this.resolvers.countSeriousInjuriesCausedByTeam(
      this.statistics,
      scope,
    );
  }

  resolveLastingInjuriesCaused(scope: FactScope) {
    return this.resolvers.countLastingInjuriesCausedByTeam(
      this.statistics,
      scope,
    );
  }

  resolveDeathsCaused(scope: FactScope) {
    return this.resolvers.countDeathsCausedByTeam(this.statistics, scope);
  }

  resolveFoulsCommitted(scope: FactScope) {
    return this.resolvers.countFoulsCommittedByTeam(this.statistics, scope);
  }

  resolveTimesSentOff(scope: FactScope) {
    return this.resolvers.countTimesSentOffByTeam(this.statistics, scope);
  }

  resolveCasualtiesSuffered(scope: FactScope) {
    return this.resolvers.countCasualtiesSufferedByTeam(this.statistics, scope);
  }

  resolveSeriousInjuriesSuffered(scope: FactScope) {
    return this.resolvers.countSeriousInjuriesSufferedByTeam(
      this.statistics,
      scope,
    );
  }

  resolveLastingInjuriesSuffered(scope: FactScope) {
    return this.resolvers.countLastingInjuriesSufferedByTeam(
      this.statistics,
      scope,
    );
  }

  resolveDeathsSuffered(scope: FactScope) {
    return this.resolvers.countDeathsSufferedByTeam(this.statistics, scope);
  }

  resolveTrophiesWon(scope: FactScope) {
    return this.resolvers.countTrophiesByTeam(this.statistics, scope);
  }

  /**
   * The three toplists below take a narrower scope than the table above
   * allows (matches played and competitions played are era-scoped only; eras
   * active is unscoped), so they stay hand-written rather than widening their
   * public signatures to accept a competitionId they would ignore.
   */
  resolveMatchesPlayed(
    scope: FactScope,
  ): Promise<string | InteractionReplyOptions> {
    return this.leaderboard.resolveToplist<TeamToplistRow>({
      title: 'Teams by matches played',
      fetchRows: async (limit) =>
        this.decorateTeamRows(
          await this.statistics.countMatchesPlayedByTeam(scope, limit),
        ),
      timeoutMessage: TEAM_TOPLIST_TIMEOUT_MESSAGE,
      noDataMessage: TEAM_TOPLIST_NO_DATA_MESSAGE,
      entityLink: this.teamLink,
      formatRow: (row) => this.formatTeamRow(row),
    });
  }

  /**
   * The three match-outcome toplists differ only in title and backing count,
   * so they share one private builder rather than repeating the same
   * resolveToplist call three times. Same precedent as
   * CoachToplistService.resolveGapToplist. They stay hand-written (rather than
   * joining the toplist factory) to sit next to resolveMatchesPlayed, whose
   * league/era/category-only scope they share.
   */
  private resolveMatchOutcomeToplist(options: {
    title: string;
    fetchRows: (limit: number) => Promise<TeamToplistRow[]>;
  }): Promise<string | InteractionReplyOptions> {
    return this.leaderboard.resolveToplist<TeamToplistRow>({
      title: options.title,
      fetchRows: async (limit) =>
        this.decorateTeamRows(await options.fetchRows(limit)),
      timeoutMessage: TEAM_TOPLIST_TIMEOUT_MESSAGE,
      noDataMessage: TEAM_TOPLIST_NO_DATA_MESSAGE,
      entityLink: this.teamLink,
      formatRow: (row) => this.formatTeamRow(row),
    });
  }

  resolveMatchesWon(
    scope: FactScope,
  ): Promise<string | InteractionReplyOptions> {
    return this.resolveMatchOutcomeToplist({
      title: 'Teams by matches won',
      fetchRows: (limit) => this.statistics.countMatchesWonByTeam(scope, limit),
    });
  }

  resolveMatchesLost(
    scope: FactScope,
  ): Promise<string | InteractionReplyOptions> {
    return this.resolveMatchOutcomeToplist({
      title: 'Teams by matches lost',
      fetchRows: (limit) =>
        this.statistics.countMatchesLostByTeam(scope, limit),
    });
  }

  resolveMatchesDrawn(
    scope: FactScope,
  ): Promise<string | InteractionReplyOptions> {
    return this.resolveMatchOutcomeToplist({
      title: 'Teams by matches drawn',
      fetchRows: (limit) =>
        this.statistics.countMatchesDrawnByTeam(scope, limit),
    });
  }

  resolveCompetitionsPlayed(
    scope: FactScope,
  ): Promise<string | InteractionReplyOptions> {
    return this.leaderboard.resolveToplist<TeamToplistRow>({
      title: 'Teams by competitions played',
      fetchRows: async (limit) =>
        this.decorateTeamRows(
          await this.statistics.countCompetitionsByTeam(scope, limit),
        ),
      timeoutMessage: TEAM_TOPLIST_TIMEOUT_MESSAGE,
      noDataMessage: TEAM_TOPLIST_NO_DATA_MESSAGE,
      entityLink: this.teamLink,
      formatRow: (row) => this.formatTeamRow(row),
    });
  }

  resolveErasActive(): Promise<string | InteractionReplyOptions> {
    return this.leaderboard.resolveToplist<TeamToplistRow>({
      title: 'Teams by eras active',
      fetchRows: async (limit) =>
        this.decorateTeamRows(await this.statistics.countErasByTeam(limit)),
      timeoutMessage: TEAM_TOPLIST_TIMEOUT_MESSAGE,
      noDataMessage: TEAM_TOPLIST_NO_DATA_MESSAGE,
      entityLink: this.teamLink,
      formatRow: (row) => this.formatTeamRow(row),
    });
  }

  /**
   * Every per-match average toplist shares this builder; each differs only
   * in its measure, its backing `TeamAverageStatisticsService` query and its direction. The
   * average is carried as the row's `count` because the leaderboard ranks
   * ties on `count`; the game-data query has already rounded it to two
   * decimals and applied the minimum-matches floor. Hand-written rather than
   * factory-built: like the matches-played toplists they take league, era
   * and match category but not competition, and they pass a direction.
   */
  private resolveAverageToplist(options: {
    measure: string;
    method: TeamAverageMethod;
    scope: FactScope;
    direction: TeamAverageDirection;
  }): Promise<string | InteractionReplyOptions> {
    const { measure, method, scope, direction } = options;
    return this.leaderboard.resolveToplist<TeamToplistRow>({
      title: `Teams by average ${measure} per match (${direction === 'desc' ? 'highest' : 'lowest'} first)`,
      fetchRows: async (limit) =>
        this.decorateTeamRows(
          (await this.averages[method](scope, direction, limit)).map(
            ({ average, ...row }) => ({ ...row, count: average }),
          ),
        ),
      timeoutMessage: TEAM_TOPLIST_TIMEOUT_MESSAGE,
      noDataMessage: TEAM_TOPLIST_NO_DATA_MESSAGE,
      entityLink: this.teamLink,
      formatRow: (row) =>
        `${row.rank}. ${row.name}${row.contextSuffix ?? ''} — ${this.numbers.decimal(row.count)} per match`,
    });
  }

  resolveAverageTouchdownsScoredDescending(
    scope: FactScope,
  ): Promise<string | InteractionReplyOptions> {
    return this.resolveAverageToplist({
      measure: 'touchdowns scored',
      method: 'averageTouchdownsScoredByTeam',
      scope,
      direction: 'desc',
    });
  }

  resolveAverageTouchdownsScoredAscending(
    scope: FactScope,
  ): Promise<string | InteractionReplyOptions> {
    return this.resolveAverageToplist({
      measure: 'touchdowns scored',
      method: 'averageTouchdownsScoredByTeam',
      scope,
      direction: 'asc',
    });
  }

  resolveAverageTouchdownsConcededDescending(
    scope: FactScope,
  ): Promise<string | InteractionReplyOptions> {
    return this.resolveAverageToplist({
      measure: 'touchdowns conceded',
      method: 'averageTouchdownsConcededByTeam',
      scope,
      direction: 'desc',
    });
  }

  resolveAverageTouchdownsConcededAscending(
    scope: FactScope,
  ): Promise<string | InteractionReplyOptions> {
    return this.resolveAverageToplist({
      measure: 'touchdowns conceded',
      method: 'averageTouchdownsConcededByTeam',
      scope,
      direction: 'asc',
    });
  }

  resolveAverageCasualtiesCausedDescending(
    scope: FactScope,
  ): Promise<string | InteractionReplyOptions> {
    return this.resolveAverageToplist({
      measure: 'casualties inflicted',
      method: 'averageCasualtiesCausedByTeam',
      scope,
      direction: 'desc',
    });
  }

  resolveAverageCasualtiesCausedAscending(
    scope: FactScope,
  ): Promise<string | InteractionReplyOptions> {
    return this.resolveAverageToplist({
      measure: 'casualties inflicted',
      method: 'averageCasualtiesCausedByTeam',
      scope,
      direction: 'asc',
    });
  }

  resolveAverageCasualtiesSufferedDescending(
    scope: FactScope,
  ): Promise<string | InteractionReplyOptions> {
    return this.resolveAverageToplist({
      measure: 'casualties suffered',
      method: 'averageCasualtiesSufferedByTeam',
      scope,
      direction: 'desc',
    });
  }

  resolveAverageCasualtiesSufferedAscending(
    scope: FactScope,
  ): Promise<string | InteractionReplyOptions> {
    return this.resolveAverageToplist({
      measure: 'casualties suffered',
      method: 'averageCasualtiesSufferedByTeam',
      scope,
      direction: 'asc',
    });
  }

  resolveAverageSeriousInjuriesCausedDescending(
    scope: FactScope,
  ): Promise<string | InteractionReplyOptions> {
    return this.resolveAverageToplist({
      measure: 'serious injuries inflicted',
      method: 'averageSeriousInjuriesCausedByTeam',
      scope,
      direction: 'desc',
    });
  }

  resolveAverageSeriousInjuriesCausedAscending(
    scope: FactScope,
  ): Promise<string | InteractionReplyOptions> {
    return this.resolveAverageToplist({
      measure: 'serious injuries inflicted',
      method: 'averageSeriousInjuriesCausedByTeam',
      scope,
      direction: 'asc',
    });
  }

  resolveAverageSeriousInjuriesSufferedDescending(
    scope: FactScope,
  ): Promise<string | InteractionReplyOptions> {
    return this.resolveAverageToplist({
      measure: 'serious injuries suffered',
      method: 'averageSeriousInjuriesSufferedByTeam',
      scope,
      direction: 'desc',
    });
  }

  resolveAverageSeriousInjuriesSufferedAscending(
    scope: FactScope,
  ): Promise<string | InteractionReplyOptions> {
    return this.resolveAverageToplist({
      measure: 'serious injuries suffered',
      method: 'averageSeriousInjuriesSufferedByTeam',
      scope,
      direction: 'asc',
    });
  }

  resolveAverageLastingInjuriesCausedDescending(
    scope: FactScope,
  ): Promise<string | InteractionReplyOptions> {
    return this.resolveAverageToplist({
      measure: 'lasting injuries inflicted',
      method: 'averageLastingInjuriesCausedByTeam',
      scope,
      direction: 'desc',
    });
  }

  resolveAverageLastingInjuriesCausedAscending(
    scope: FactScope,
  ): Promise<string | InteractionReplyOptions> {
    return this.resolveAverageToplist({
      measure: 'lasting injuries inflicted',
      method: 'averageLastingInjuriesCausedByTeam',
      scope,
      direction: 'asc',
    });
  }

  resolveAverageLastingInjuriesSufferedDescending(
    scope: FactScope,
  ): Promise<string | InteractionReplyOptions> {
    return this.resolveAverageToplist({
      measure: 'lasting injuries suffered',
      method: 'averageLastingInjuriesSufferedByTeam',
      scope,
      direction: 'desc',
    });
  }

  resolveAverageLastingInjuriesSufferedAscending(
    scope: FactScope,
  ): Promise<string | InteractionReplyOptions> {
    return this.resolveAverageToplist({
      measure: 'lasting injuries suffered',
      method: 'averageLastingInjuriesSufferedByTeam',
      scope,
      direction: 'asc',
    });
  }

  resolveAverageDeathsCausedDescending(
    scope: FactScope,
  ): Promise<string | InteractionReplyOptions> {
    return this.resolveAverageToplist({
      measure: 'opponents killed',
      method: 'averageDeathsCausedByTeam',
      scope,
      direction: 'desc',
    });
  }

  resolveAverageDeathsCausedAscending(
    scope: FactScope,
  ): Promise<string | InteractionReplyOptions> {
    return this.resolveAverageToplist({
      measure: 'opponents killed',
      method: 'averageDeathsCausedByTeam',
      scope,
      direction: 'asc',
    });
  }

  resolveAverageDeathsSufferedDescending(
    scope: FactScope,
  ): Promise<string | InteractionReplyOptions> {
    return this.resolveAverageToplist({
      measure: 'deaths suffered',
      method: 'averageDeathsSufferedByTeam',
      scope,
      direction: 'desc',
    });
  }

  resolveAverageDeathsSufferedAscending(
    scope: FactScope,
  ): Promise<string | InteractionReplyOptions> {
    return this.resolveAverageToplist({
      measure: 'deaths suffered',
      method: 'averageDeathsSufferedByTeam',
      scope,
      direction: 'asc',
    });
  }

  resolveEventfulMatchesDescending(
    scope: FactScope,
  ): Promise<string | InteractionReplyOptions> {
    return this.resolveAverageToplist({
      measure: 'match events',
      method: 'averageMatchEventsByTeam',
      scope,
      direction: 'desc',
    });
  }

  resolveEventfulMatchesAscending(
    scope: FactScope,
  ): Promise<string | InteractionReplyOptions> {
    return this.resolveAverageToplist({
      measure: 'match events',
      method: 'averageMatchEventsByTeam',
      scope,
      direction: 'asc',
    });
  }
}
