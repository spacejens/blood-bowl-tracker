import { Module } from '@nestjs/common';

import { DecidingMatchesService } from './deciding-matches.service';
import { NominationAnnouncementRecordsService } from './nomination-announcement-records.service';
import { NominationStagesService } from './nomination-stages.service';

@Module({
  providers: [
    NominationStagesService,
    DecidingMatchesService,
    NominationAnnouncementRecordsService,
  ],
  exports: [NominationStagesService, NominationAnnouncementRecordsService],
})
export class NominationStagesModule {}
