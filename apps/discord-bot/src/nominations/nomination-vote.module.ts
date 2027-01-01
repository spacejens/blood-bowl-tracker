import { NominationVotingModule } from '@blood-bowl-tracker/game-data';
import { Module } from '@nestjs/common';

import { InsightsModule } from '../insights/insights.module';
import { ClockService } from '../shared/clock.service';
import { OptionIdService } from '../slash-commands/option-id.service';
import { NominationTextModule } from './nomination-text.module';
import { NominationVoteHandlerService } from './nomination-vote-handler.service';
import { NominationVoteIdsService } from './nomination-vote-ids.service';
import { NominationVotePickerService } from './nomination-vote-picker.service';

/**
 * Answers the voting components of the Season MVP ballots, which
 * `NominationsModule` posts. `DiscordClientService`, `MemberRoleAccessService`
 * and `DiscordBotConfigService` come from `@Global()` modules `AppModule`
 * registers. `InsightsModule` supplies the look of the player options.
 */
@Module({
  imports: [NominationVotingModule, InsightsModule, NominationTextModule],
  providers: [
    NominationVoteHandlerService,
    NominationVotePickerService,
    NominationVoteIdsService,
    OptionIdService,
    ClockService,
  ],
})
export class NominationVoteModule {}
