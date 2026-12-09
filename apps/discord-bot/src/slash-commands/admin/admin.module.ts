import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { TpPathsModule } from '@blood-bowl-tracker/tp-paths';
import { Module } from '@nestjs/common';

import { TpImportModule } from '../../tp-import/tp-import.module';
import { SlashCommandRegistryModule } from '../slash-command-registry.module';
import { ImportTpCommandService } from './import-tp-command.service';
import { ImportTpProgressService } from './import-tp-progress.service';
import { ImportTpReplyService } from './import-tp-reply.service';

/**
 * League-administrator commands, restricted to the deployment's `admin`
 * role: currently `/importtp`.
 *
 * `TpImportModule` supplies the TP import dispatch and error-list fitting shared
 * with the TP feed; `TpPathsModule` the URL classifier. `TpImportModule` also
 * supplies `TpImportShutdownService`, which `/importtp` registers its imports
 * with. `DiscordBotConfigService` is global.
 * `SlashCommandRegistryModule` supplies the shared registry singleton.
 * `ImportTpProgressService` shows an import's progress through
 * `ReplyProgressService`, which the `@Global()` `DiscordClientModule` supplies.
 * `ErrorLogService` is dependency-free and logs unexpected exceptions.
 */
@Module({
  imports: [SlashCommandRegistryModule, TpImportModule, TpPathsModule],
  providers: [
    ImportTpCommandService,
    ImportTpProgressService,
    ImportTpReplyService,
    ErrorLogService,
  ],
})
export class AdminModule {}
