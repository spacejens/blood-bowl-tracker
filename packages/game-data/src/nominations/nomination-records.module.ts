import { Module } from '@nestjs/common';

import { NominationRecordsService } from './nomination-records.service';

@Module({
  providers: [NominationRecordsService],
  exports: [NominationRecordsService],
})
export class NominationRecordsModule {}
