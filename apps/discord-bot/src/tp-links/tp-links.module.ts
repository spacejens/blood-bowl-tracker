import {
  CompetitionsQueriesModule,
  TeamsQueriesModule,
} from '@blood-bowl-tracker/game-data-queries';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { TpPathsModule } from '@blood-bowl-tracker/tp-paths';
import { Module } from '@nestjs/common';

import { DatabaseTimeoutService } from '../database-timeout.service';
import { TpLinkLineService } from './tp-link-line.service';
import { TpLinksService } from './tp-links.service';

/**
 * "Show in TP" links for deepdives and bounty announcements.
 * `DiscordBotConfigService` comes from the `@Global()` config module;
 * `DatabaseTimeoutService` and `ErrorLogService` are stateless and
 * dependency-free, so they are provided here.
 */
@Module({
  imports: [TeamsQueriesModule, CompetitionsQueriesModule, TpPathsModule],
  providers: [
    TpLinksService,
    TpLinkLineService,
    DatabaseTimeoutService,
    ErrorLogService,
  ],
  exports: [TpLinksService, TpLinkLineService],
})
export class TpLinksModule {}
