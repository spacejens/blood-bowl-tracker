import { Module } from '@nestjs/common';

import { NominationStagesModule } from './nomination-stages.module';
import { NominationVotesService } from './nomination-votes.service';

/** Voting on nominated players: casting votes, ballots and closing rounds. */
@Module({
  imports: [NominationStagesModule],
  providers: [NominationVotesService],
  exports: [NominationVotesService, NominationStagesModule],
})
export class NominationVotingModule {}
