import {
  CompetitionsModule,
  PlayerSkillsModule,
  PositionRulesSetKeywordsModule,
  PositionRulesSetSkillsModule,
  PositionRulesSetsModule,
} from '@blood-bowl-tracker/game-data';
import {
  BountyToplistQueriesModule,
  CharacteristicDisplayFormattingModule,
  CoachesQueriesModule,
  CompetitionGroupsQueriesModule,
  CompetitionsQueriesModule,
  DateToplistModule,
  ErasQueriesModule,
  ExternalSystemsQueriesModule,
  KeywordsQueriesModule,
  LeaguesQueriesModule,
  MatchesQueriesModule,
  NominationsQueriesModule,
  OnThisDateModule,
  OnThisDateScheduledMatchesModule,
  PlayerContextNamesModule,
  PlayersQueriesModule,
  PositionsQueriesModule,
  RacesQueriesModule,
  RulesSetsQueriesModule,
  SkillsQueriesModule,
  TeamRaceCoachNamesModule,
  TeamsQueriesModule,
  TrophiesQueriesModule,
  TrophyAwardsQueriesModule,
} from '@blood-bowl-tracker/game-data-queries';
import { GameRulesModule } from '@blood-bowl-tracker/game-rules';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Module } from '@nestjs/common';

import { CatalogOptionLinesService } from '../catalog-option-lines.service';
import { ComponentTextService } from '../component-text.service';
import { DatabaseTimeoutService } from '../database-timeout.service';
import { PlayerKillerInfoFormatterService } from '../deepdive/facts/player-killer-info-formatter.service';
import { PlayerRowButtonService } from '../deepdive/player-row-button.service';
import { EntityComponentsService } from '../entity-components.service';
import { EntityOptionDescriptionsService } from '../entity-option-descriptions.service';
import { ScopeOptionLinesService } from '../scope-option-lines.service';
import { ClockService } from '../shared/clock.service';
import { DateButtonIdService } from '../shared/date-button-id.service';
import { DateRangeFormatterService } from '../shared/date-range-formatter.service';
import { EraSectionGrouperService } from '../shared/era-section-grouper.service';
import { EventCountLinesService } from '../shared/event-count-lines.service';
import { ListDescriptionService } from '../shared/list-description.service';
import { MonthDayService } from '../shared/month-day.service';
import { NumberFormatterService } from '../shared/number-formatter.service';
import { DefaultLeagueService } from './default-league.service';
import { FACT_TREE } from './fact-tree.token';
import { FactTreeFactoryService } from './fact-tree-factory.service';
import { FactTreeNavigationService } from './fact-tree-navigation.service';
import { CoachAverageToplistService } from './facts/coach-average-toplist.service';
import { CoachBountyToplistService } from './facts/coach-bounty-toplist.service';
import { CoachToplistService } from './facts/coach-toplist.service';
import { CoachesListService } from './facts/coaches-list.service';
import { CompetitionGroupsListService } from './facts/competition-groups-list.service';
import { DateToplistFactsService } from './facts/date-toplist.service';
import { ErasListService } from './facts/eras-list.service';
import { ExpensiveMistakesToplistService } from './facts/expensive-mistakes-toplist.service';
import { MatchCategoryLabelService } from './facts/match-category-label.service';
import { OnThisDateFactsService } from './facts/on-this-date.service';
import { OpponentListFormatterService } from './facts/opponent-list-formatter.service';
import { PlayerBountyToplistService } from './facts/player-bounty-toplist.service';
import { PlayerSppInMatchToplistService } from './facts/player-spp-in-match-toplist.service';
import { PlayerToplistService } from './facts/player-toplist.service';
import { PositionToplistService } from './facts/position-toplist.service';
import { RaceToplistService } from './facts/race-toplist.service';
import { ScheduledMatchesSectionService } from './facts/scheduled-matches-section.service';
import { SkillToplistService } from './facts/skill-toplist.service';
import { StarPlayerToplistService } from './facts/star-player-toplist.service';
import { StarPlayersListService } from './facts/star-players-list.service';
import { StatsSummaryFactsService } from './facts/stats-summary.service';
import { StatsSummaryEmbedService } from './facts/stats-summary-embed.service';
import { TeamBountyToplistService } from './facts/team-bounty-toplist.service';
import { TeamSppInMatchToplistService } from './facts/team-spp-in-match-toplist.service';
import { TeamToplistService } from './facts/team-toplist.service';
import { ToplistFactoryService } from './facts/toplist-factory.service';
import { TrophiesListService } from './facts/trophies-list.service';
import { LeaderboardService } from './leaderboard.service';
import { PlayerContextService } from './player-context.service';
import { RandomInsightsScopeService } from './random-insights-scope.service';
import { RandomSourceService } from './random-source.service';
import { TeamContextService } from './team-context.service';
import { ToplistHeadingService } from './toplist-heading.service';

// game-data and game-data-queries modules the insights and deepdives read through.
const GAME_DATA_MODULES = [
  BountyToplistQueriesModule,
  CoachesQueriesModule,
  CompetitionGroupsQueriesModule,
  CompetitionsModule,
  CompetitionsQueriesModule,
  LeaguesQueriesModule,
  ErasQueriesModule,
  GameRulesModule,
  DateToplistModule,
  OnThisDateModule,
  OnThisDateScheduledMatchesModule,
  PlayerContextNamesModule,
  PlayersQueriesModule,
  RacesQueriesModule,
  TeamRaceCoachNamesModule,
  TeamsQueriesModule,
  PlayerSkillsModule,
  PositionsQueriesModule,
  PositionRulesSetsModule,
  PositionRulesSetSkillsModule,
  PositionRulesSetKeywordsModule,
  CharacteristicDisplayFormattingModule,
  SkillsQueriesModule,
  KeywordsQueriesModule,
  ExternalSystemsQueriesModule,
  MatchesQueriesModule,
  NominationsQueriesModule,
  RulesSetsQueriesModule,
  TrophiesQueriesModule,
  TrophyAwardsQueriesModule,
];

@Module({
  imports: GAME_DATA_MODULES,
  providers: [
    DatabaseTimeoutService,
    ComponentTextService,
    EntityComponentsService,
    EntityOptionDescriptionsService,
    ScopeOptionLinesService,
    CatalogOptionLinesService,
    ErrorLogService,
    PlayerRowButtonService,
    PlayerKillerInfoFormatterService,
    LeaderboardService,
    ToplistFactoryService,
    ToplistHeadingService,
    TeamContextService,
    PlayerContextService,
    DateRangeFormatterService,
    NumberFormatterService,
    EraSectionGrouperService,
    EventCountLinesService,
    ListDescriptionService,
    ClockService,
    MonthDayService,
    DateButtonIdService,
    FactTreeFactoryService,
    FactTreeNavigationService,
    RandomSourceService,
    RandomInsightsScopeService,
    DefaultLeagueService,
    CoachToplistService,
    CoachAverageToplistService,
    RaceToplistService,
    PositionToplistService,
    SkillToplistService,
    TeamToplistService,
    PlayerToplistService,
    MatchCategoryLabelService,
    ExpensiveMistakesToplistService,
    CoachBountyToplistService,
    TeamBountyToplistService,
    PlayerBountyToplistService,
    OpponentListFormatterService,
    PlayerSppInMatchToplistService,
    TeamSppInMatchToplistService,
    CoachesListService,
    ErasListService,
    CompetitionGroupsListService,
    StatsSummaryEmbedService,
    StatsSummaryFactsService,
    StarPlayerToplistService,
    StarPlayersListService,
    TrophiesListService,
    OnThisDateFactsService,
    ScheduledMatchesSectionService,
    DateToplistFactsService,
    {
      provide: FACT_TREE,
      useFactory: (factory: FactTreeFactoryService) => factory.build(),
      inject: [FactTreeFactoryService],
    },
  ],
  exports: [
    ...GAME_DATA_MODULES,
    DatabaseTimeoutService,
    ComponentTextService,
    EntityComponentsService,
    EntityOptionDescriptionsService,
    PlayerRowButtonService,
    PlayerKillerInfoFormatterService,
    LeaderboardService,
    ToplistFactoryService,
    ToplistHeadingService,
    TeamContextService,
    PlayerContextService,
    DateRangeFormatterService,
    NumberFormatterService,
    EraSectionGrouperService,
    EventCountLinesService,
    ListDescriptionService,
    ClockService,
    MonthDayService,
    DateButtonIdService,
    FactTreeNavigationService,
    RandomSourceService,
    RandomInsightsScopeService,
    DefaultLeagueService,
    CoachToplistService,
    CoachAverageToplistService,
    RaceToplistService,
    PositionToplistService,
    SkillToplistService,
    TeamToplistService,
    PlayerToplistService,
    MatchCategoryLabelService,
    ExpensiveMistakesToplistService,
    PlayerSppInMatchToplistService,
    TeamSppInMatchToplistService,
    CoachesListService,
    ErasListService,
    CompetitionGroupsListService,
    StatsSummaryFactsService,
    StarPlayerToplistService,
    StarPlayersListService,
    TrophiesListService,
    OnThisDateFactsService,
    DateToplistFactsService,
    FACT_TREE,
  ],
})
export class InsightsModule {}
