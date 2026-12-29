import { GameEventsModule } from '@blood-bowl-tracker/game-events';
import { ImportTpServerModule } from '@blood-bowl-tracker/import-tp-server';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Module } from '@nestjs/common';

import { NominationImportModule } from '../nominations/nomination-import.module';
import { NumberFormatterService } from '../shared/number-formatter.service';
import { ErrorListFitService } from './error-list-fit.service';
import { TpImportDispatchService } from './tp-import-dispatch.service';
import { TpImportFailureService } from './tp-import-failure.service';
import { TpImportShutdownService } from './tp-import-shutdown.service';
import { TpImportShutdownNoticeService } from './tp-import-shutdown-notice.service';

/**
 * TP importing shared by every part of the bot that learns of a TP page:
 * the `/importtp` slash command and the TP notification feed. Both import a
 * page through the same dispatch, so they import it the same way, judge
 * the outcome through the same `TpImportFailureService`, so both agree on
 * what a failure is, and fit long error lists to Discord's limits through
 * the same `ErrorListFitService`, so both say how many errors were left out
 * the same way.
 *
 * `TpImportShutdownService` is the one registry of running imports both
 * callers register with, so a shutdown waits for all of them; its notices
 * reach Discord through the `@Global()` `DiscordClientModule` and
 * `DiscordBotConfigService`.
 *
 * `NumberFormatterService` is stateless, so this module's instance, which the
 * failure, error-list and shutdown-notice services count with and which it
 * exports, is harmless next to the other modules' own instances.
 *
 * `NominationImportModule` lets the dispatch tell nominations about every import
 * that finishes, whichever caller asked for it.
 *
 * `ImportTpServerModule` needs `TP_CONNECTION_PROVIDER` and packages/db's
 * `DB`, both supplied by `@Global()` modules `AppModule` registers
 * (`TpConnectionModule`, `DbModule`).
 */
@Module({
  imports: [ImportTpServerModule, GameEventsModule, NominationImportModule],
  providers: [
    TpImportDispatchService,
    TpImportFailureService,
    ErrorListFitService,
    TpImportShutdownService,
    TpImportShutdownNoticeService,
    ErrorLogService,
    NumberFormatterService,
  ],
  exports: [
    TpImportDispatchService,
    TpImportFailureService,
    ErrorListFitService,
    TpImportShutdownService,
    NumberFormatterService,
  ],
})
export class TpImportModule {}
