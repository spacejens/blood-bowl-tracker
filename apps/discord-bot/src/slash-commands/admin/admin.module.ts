import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { TpPathsModule } from '@blood-bowl-tracker/tp-paths';
import { Module } from '@nestjs/common';

import { NumberFormatterService } from '../../shared/number-formatter.service';
import { TpImportModule } from '../../tp-import/tp-import.module';
import { SlashCommandRegistryModule } from '../slash-command-registry.module';
import { GivenUpEventsButtonHandlerService } from './given-up-events-button-handler.service';
import { GivenUpEventsButtonsService } from './given-up-events-buttons.service';
import { GivenUpEventsCommandService } from './given-up-events-command.service';
import { GivenUpEventsFormatterService } from './given-up-events-formatter.service';
import { ImportTpCommandService } from './import-tp-command.service';
import { ImportTpProgressService } from './import-tp-progress.service';
import { ImportTpReplyService } from './import-tp-reply.service';

/**
 * League-administrator commands, restricted to the deployment's `admin`
 * role: `/importtp` and `/givenupevents`.
 *
 * `TpImportModule` supplies the TP import dispatch and error-list fitting shared
 * with the TP feed; `TpPathsModule` the URL classifier. `TpImportModule` also
 * supplies `TpImportShutdownService`, which `/importtp` registers its imports
 * with. `DiscordBotConfigService` is global.
 * `SlashCommandRegistryModule` supplies the shared registry singleton.
 * `ImportTpProgressService` shows an import's progress through
 * `ReplyProgressService`, which the `@Global()` `DiscordClientModule` supplies.
 * `/givenupevents` and its buttons use `GameEventGiveUpService` and
 * `GameEventReplayService` from the global `GameEventDispatchModule` that
 * `AppModule` registers, and `MemberRoleAccessService`,
 * `CommandDeferralService` and `ADMIN_COMMAND_ROLE_ID` from the `@Global()`
 * `DiscordClientModule`.
 * `ErrorLogService` is dependency-free and logs unexpected exceptions.
 * `NumberFormatterService` is stateless, so this module's own instance is
 * harmless next to the other modules' instances.
 */
@Module({
  imports: [SlashCommandRegistryModule, TpImportModule, TpPathsModule],
  providers: [
    ImportTpCommandService,
    ImportTpProgressService,
    ImportTpReplyService,
    GivenUpEventsCommandService,
    GivenUpEventsFormatterService,
    GivenUpEventsButtonsService,
    GivenUpEventsButtonHandlerService,
    ErrorLogService,
    NumberFormatterService,
  ],
})
export class AdminModule {}
