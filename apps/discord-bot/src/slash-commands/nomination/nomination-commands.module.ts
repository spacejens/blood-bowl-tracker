import { NominationStagesModule } from '@blood-bowl-tracker/game-data';
import {
  CompetitionsQueriesModule,
  NominationsQueriesModule,
} from '@blood-bowl-tracker/game-data-queries';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Module } from '@nestjs/common';

import { DatabaseTimeoutService } from '../../database-timeout.service';
import { InsightsModule } from '../../insights/insights.module';
import { NominationPostsModule } from '../../nominations/nomination-posts.module';
import { NominationsModule } from '../../nominations/nominations.module';
import { AutocompleteChoiceLabelService } from '../autocomplete-choice-label.service';
import { OptionIdService } from '../option-id.service';
import { SlashCommandRegistryModule } from '../slash-command-registry.module';
import { NominateAutocompleteService } from './nominate-autocomplete.service';
import { NominateCommandService } from './nominate-command.service';
import { NominationListPagesService } from './nomination-list-pages.service';
import { NominationListReplyService } from './nomination-list-reply.service';
import { NominationPlayerOptionService } from './nomination-player-option.service';
import { NominationRemoverService } from './nomination-remover.service';
import { NominationsCommandService } from './nominations-command.service';
import { NominationsPageHandlerService } from './nominations-page-handler.service';
import { NominatorNamesService } from './nominator-names.service';
import { OpenNominationsCommandService } from './open-nominations-command.service';
import { RemoveNominationCommandService } from './remove-nomination-command.service';

/**
 * The nomination commands: `/nominate`, `/nominations` and
 * `/removenomination` for everyone, and the league-administrator
 * `/opennominations`, restricted to the deployment's `admin` role.
 *
 * `NominationStagesModule` (game-data) opens competitions,
 * `CompetitionsQueriesModule` searches them and `NominationsQueriesModule`
 * reads who can be nominated and who has been. `NominationPostsModule` stores
 * and posts nominations, and `NominationsModule` runs the stage check after an
 * opening or a removal.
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
    NominationsCommandService,
    NominationsPageHandlerService,
    NominationListReplyService,
    NominationListPagesService,
    RemoveNominationCommandService,
    NominationRemoverService,
    NominatorNamesService,
    ErrorLogService,
    OpenNominationsCommandService,
    OptionIdService,
    AutocompleteChoiceLabelService,
    DatabaseTimeoutService,
  ],
})
export class NominationCommandsModule {}
