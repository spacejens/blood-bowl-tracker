import { NominationStagesModule } from '@blood-bowl-tracker/game-data';
import { CompetitionsQueriesModule } from '@blood-bowl-tracker/game-data-queries';
import { Module } from '@nestjs/common';

import { InsightsModule } from '../../insights/insights.module';
import { NominationsModule } from '../../nominations/nominations.module';
import { AutocompleteChoiceLabelService } from '../autocomplete-choice-label.service';
import { OptionIdService } from '../option-id.service';
import { SlashCommandRegistryModule } from '../slash-command-registry.module';
import { OpenNominationsCommandService } from './open-nominations-command.service';

/**
 * The league-administrator nomination command, restricted to the deployment's
 * `admin` role: `/opennominations`.
 *
 * `NominationStagesModule` (game-data) opens competitions and
 * `CompetitionsQueriesModule` searches them. `NominationsModule` runs the stage
 * check after an opening. `InsightsModule` supplies the
 * context and date formatting that `AutocompleteChoiceLabelService`
 * (stateless, so a second instance here is harmless) builds on.
 * `SlashCommandRegistryModule` supplies the shared registry singleton.
 */
@Module({
  imports: [
    NominationStagesModule,
    CompetitionsQueriesModule,
    NominationsModule,
    InsightsModule,
    SlashCommandRegistryModule,
  ],
  providers: [
    OpenNominationsCommandService,
    OptionIdService,
    AutocompleteChoiceLabelService,
  ],
})
export class NominationCommandsModule {}
