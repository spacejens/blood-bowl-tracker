import { Module } from '@nestjs/common';

import { DecidingMatchesService } from './deciding-matches.service';
import { NominatedTrophiesService } from './nominated-trophies.service';
import { NominationAnnouncementRecordsService } from './nomination-announcement-records.service';
import { NominationStagesService } from './nomination-stages.service';

@Module({
  providers: [
    NominationStagesService,
    DecidingMatchesService,
    NominatedTrophiesService,
    NominationAnnouncementRecordsService,
  ],
  exports: [
    NominationStagesService,
    NominatedTrophiesService,
    NominationAnnouncementRecordsService,
  ],
})
export class NominationStagesModule {}
