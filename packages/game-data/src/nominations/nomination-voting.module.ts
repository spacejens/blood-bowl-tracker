import { Module } from '@nestjs/common';

import { TrophyAwardsModule } from '../trophy-awards/trophy-awards.module';
import { NominationBallotRecordsService } from './nomination-ballot-records.service';
import { NominationStagesModule } from './nomination-stages.module';
import { NominationVoteClosingService } from './nomination-vote-closing.service';
import { NominationVotesService } from './nomination-votes.service';

/** Voting on nominated players: casting votes, ballots and closing rounds. */
@Module({
  imports: [NominationStagesModule, TrophyAwardsModule],
  providers: [
    NominationVotesService,
    NominationVoteClosingService,
    NominationBallotRecordsService,
  ],
  exports: [
    NominationVotesService,
    NominationVoteClosingService,
    NominationBallotRecordsService,
    NominationStagesModule,
  ],
})
export class NominationVotingModule {}
