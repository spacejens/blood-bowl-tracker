import { NominationVotingModule } from '@blood-bowl-tracker/game-data';
import { PlayerContextNamesModule } from '@blood-bowl-tracker/game-data-queries';
import { Module } from '@nestjs/common';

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
 * registers.
 */
@Module({
  imports: [
    NominationVotingModule,
    PlayerContextNamesModule,
    NominationTextModule,
  ],
  providers: [
    NominationVoteHandlerService,
    NominationVotePickerService,
    NominationVoteIdsService,
    OptionIdService,
    ClockService,
  ],
})
export class NominationVoteModule {}
