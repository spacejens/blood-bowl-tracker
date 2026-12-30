import { Module } from '@nestjs/common';

import { DecidingMatchesService } from './deciding-matches.service';
import { LeaderNominationRecordsService } from './leader-nomination-records.service';
import { NominatedTrophiesService } from './nominated-trophies.service';
import { NominationAnnouncementRecordsService } from './nomination-announcement-records.service';
import { NominationStagesService } from './nomination-stages.service';
import { NominationVoteTallyService } from './nomination-vote-tally.service';

@Module({
  providers: [
    NominationStagesService,
    DecidingMatchesService,
    NominatedTrophiesService,
    NominationAnnouncementRecordsService,
    NominationVoteTallyService,
    LeaderNominationRecordsService,
  ],
  exports: [
    NominationStagesService,
    NominatedTrophiesService,
    NominationAnnouncementRecordsService,
    NominationVoteTallyService,
    LeaderNominationRecordsService,
  ],
})
export class NominationStagesModule {}
