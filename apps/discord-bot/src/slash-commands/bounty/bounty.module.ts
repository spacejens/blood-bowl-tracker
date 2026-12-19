import { BountiesModule } from '@blood-bowl-tracker/game-data';
import { BountiesQueriesModule } from '@blood-bowl-tracker/game-data-queries';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Module } from '@nestjs/common';

import { BountyAnnouncementsModule } from '../../bounty-announcements/bounty-announcements.module';
import { InsightsModule } from '../../insights/insights.module';
import { AutocompleteChoiceLabelService } from '../autocomplete-choice-label.service';
import { SlashCommandRegistryModule } from '../slash-command-registry.module';
import { ActiveBountyLookupService } from './active-bounty-lookup.service';
import { AddBountyCommandService } from './add-bounty-command.service';
import { BountyAutocompleteService } from './bounty-autocomplete.service';
import { BountyOptionIdService } from './bounty-option-id.service';
import { BountyPhotoService } from './bounty-photo.service';
import { BountyReplyService } from './bounty-reply.service';
import { EditBountyCommandService } from './edit-bounty-command.service';
import { RemoveBountyCommandService } from './remove-bounty-command.service';

/**
 * The league-administrator bounty commands, restricted to the deployment's
 * `admin` role: `/addbounty`, `/editbounty` and `/removebounty`.
 *
 * `BountiesModule` (game-data) stores bounties and `BountiesQueriesModule`
 * reads them. `InsightsModule` supplies the player and team searches and the
 * context, date and number formatting the autocomplete labels need, which
 * `AutocompleteChoiceLabelService` (stateless, so a second instance here is
 * harmless) builds on. `BountyAnnouncementsModule` supplies the announcement
 * refresh each command calls after a change. `SlashCommandRegistryModule`
 * supplies the shared registry singleton.
 */
@Module({
  imports: [
    BountiesModule,
    BountiesQueriesModule,
    BountyAnnouncementsModule,
    InsightsModule,
    SlashCommandRegistryModule,
  ],
  providers: [
    AddBountyCommandService,
    EditBountyCommandService,
    RemoveBountyCommandService,
    ActiveBountyLookupService,
    BountyAutocompleteService,
    BountyOptionIdService,
    BountyPhotoService,
    BountyReplyService,
    AutocompleteChoiceLabelService,
    ErrorLogService,
  ],
})
export class BountyModule {}
