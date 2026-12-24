import { Module } from '@nestjs/common';

import { PlayersQueriesModule } from '../players/players-queries.module';
import { FoulsSufferedCountsModule } from '../shared/fouls-suffered-counts.module';
import { LikePatternModule } from '../shared/like-pattern.module';
import { MatchEventCountsModule } from '../shared/match-event-counts.module';
import { MatchOutcomeCountsModule } from '../shared/match-outcome-counts.module';
import { PerMatchAverageSqlModule } from '../shared/per-match-average-sql.module';
import { TrophyAwardCountsModule } from '../shared/trophy-award-counts.module';
import { SppInMatchModule } from '../spp/spp-in-match.module';
import { TeamAverageStatisticsService } from './team-average-statistics.service';
import { TeamsQueriesService } from './teams-queries.service';
import { TeamsStatisticsService } from './teams-statistics.service';

@Module({
  imports: [
    FoulsSufferedCountsModule,
    LikePatternModule,
    MatchEventCountsModule,
    MatchOutcomeCountsModule,
    PerMatchAverageSqlModule,
    PlayersQueriesModule,
    SppInMatchModule,
    TrophyAwardCountsModule,
  ],
  providers: [
    TeamsQueriesService,
    TeamsStatisticsService,
    TeamAverageStatisticsService,
  ],
  exports: [
    TeamsQueriesService,
    TeamsStatisticsService,
    TeamAverageStatisticsService,
  ],
})
export class TeamsQueriesModule {}
