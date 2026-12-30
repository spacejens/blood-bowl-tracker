import { Module } from '@nestjs/common';

import { DecidingMatchesService } from './deciding-matches.service';
import { LeaderNominationRecordsService } from './leader-nomination-records.service';
import { NominationAnnouncementRecordsService } from './nomination-announcement-records.service';
import { NominationStagesService } from './nomination-stages.service';

@Module({
  providers: [
    NominationStagesService,
    DecidingMatchesService,
    NominationAnnouncementRecordsService,
    LeaderNominationRecordsService,
  ],
  exports: [
    NominationStagesService,
    NominationAnnouncementRecordsService,
    LeaderNominationRecordsService,
  ],
})
export class NominationStagesModule {}
