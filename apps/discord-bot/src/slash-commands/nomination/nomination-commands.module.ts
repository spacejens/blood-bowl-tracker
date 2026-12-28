import { NominationStagesModule } from '@blood-bowl-tracker/game-data';
import {
  CompetitionsQueriesModule,
  NominationsQueriesModule,
} from '@blood-bowl-tracker/game-data-queries';
import { Module } from '@nestjs/common';

import { InsightsModule } from '../../insights/insights.module';
import { NominationPostsModule } from '../../nominations/nomination-posts.module';
import { NominationsModule } from '../../nominations/nominations.module';
import { AutocompleteChoiceLabelService } from '../autocomplete-choice-label.service';
import { OptionIdService } from '../option-id.service';
import { SlashCommandRegistryModule } from '../slash-command-registry.module';
import { NominateAutocompleteService } from './nominate-autocomplete.service';
import { NominateCommandService } from './nominate-command.service';
import { NominationPlayerOptionService } from './nomination-player-option.service';
import { OpenNominationsCommandService } from './open-nominations-command.service';

/**
 * The nomination commands: `/nominate` for everyone, and the
 * league-administrator `/opennominations`, restricted to the deployment's
 * `admin` role.
 *
 * `NominationStagesModule` (game-data) opens competitions,
 * `CompetitionsQueriesModule` searches them and `NominationsQueriesModule`
 * reads who can be nominated. `NominationPostsModule` stores and posts
 * nominations, and `NominationsModule` runs the stage check after an opening.
 * `InsightsModule` supplies the context and date formatting that
 * `AutocompleteChoiceLabelService` (stateless, so a second instance here is
 * harmless) builds on. `SlashCommandRegistryModule` supplies the shared
 * registry singleton.
 */
@Module({
  imports: [
    NominationStagesModule,
    CompetitionsQueriesModule,
    NominationsQueriesModule,
    NominationPostsModule,
    NominationsModule,
    InsightsModule,
    SlashCommandRegistryModule,
  ],
  providers: [
    NominateCommandService,
    NominateAutocompleteService,
    NominationPlayerOptionService,
    OpenNominationsCommandService,
    OptionIdService,
    AutocompleteChoiceLabelService,
  ],
})
export class NominationCommandsModule {}
