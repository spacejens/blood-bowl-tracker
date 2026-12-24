import { ManualBatchModule } from '@blood-bowl-tracker/manual-batch';
import { Module } from '@nestjs/common';

import { ManualDataReader } from './manual-data-reader.service';

@Module({
  imports: [ManualBatchModule],
  providers: [ManualDataReader],
  exports: [ManualDataReader],
})
export class DataFileModule {}
