import {
  CompetitionsQueriesModule,
  MatchesQueriesModule,
  TeamsQueriesModule,
} from '@blood-bowl-tracker/game-data-queries';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { TpPathsModule } from '@blood-bowl-tracker/tp-paths';
import { Module } from '@nestjs/common';

import { DatabaseTimeoutService } from '../database-timeout.service';
import { PlayerTpLinkEligibilityService } from './player-tp-link-eligibility.service';
import { TpLinkLineService } from './tp-link-line.service';
import { TpLinksService } from './tp-links.service';

/**
 * Links to TP for deepdives, bounty announcements, nomination posts and Season
 * MVP ballots.
 * `DiscordBotConfigService` comes from the `@Global()` config module;
 * `DatabaseTimeoutService` and `ErrorLogService` are stateless and
 * dependency-free, so they are provided here.
 */
@Module({
  imports: [
    TeamsQueriesModule,
    CompetitionsQueriesModule,
    MatchesQueriesModule,
    TpPathsModule,
  ],
  providers: [
    TpLinksService,
    TpLinkLineService,
    PlayerTpLinkEligibilityService,
    DatabaseTimeoutService,
    ErrorLogService,
  ],
  exports: [TpLinksService, TpLinkLineService, PlayerTpLinkEligibilityService],
})
export class TpLinksModule {}
