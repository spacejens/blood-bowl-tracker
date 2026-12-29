import {
  CompetitionsModule,
  ExternalSystemsModule,
  MatchesModule,
  NominationStagesModule,
} from '@blood-bowl-tracker/game-data';
import { NominationsQueriesModule } from '@blood-bowl-tracker/game-data-queries';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Module } from '@nestjs/common';

import { BotMatchNominationsService } from './bot-match-nominations.service';
import { BotNominationReasonService } from './bot-nomination-reason.service';
import { NominationImportService } from './nomination-import.service';
import { NominationPostsModule } from './nomination-posts.module';
import { NominationsModule } from './nominations.module';

/**
 * What a live import does for nominations: opening its competition,
 * nominating from its matches and checking the stages. Apart from
 * `NominationsModule`, whose stage check needs neither the match feats nor the
 * nomination posts this does. `NominationsModule` also provides the
 * `NominationDebugReporterService` used here, and `NominationPostsModule` the
 * `NominationTextService`. `BotIdentityService` comes from the `@Global()`
 * `DiscordClientModule` that `AppModule` registers.
 */
@Module({
  imports: [
    NominationsModule,
    NominationPostsModule,
    NominationStagesModule,
    ExternalSystemsModule,
    CompetitionsModule,
    MatchesModule,
    NominationsQueriesModule,
  ],
  providers: [
    NominationImportService,
    BotMatchNominationsService,
    BotNominationReasonService,
    ErrorLogService,
  ],
  exports: [NominationImportService],
})
export class NominationImportModule {}
