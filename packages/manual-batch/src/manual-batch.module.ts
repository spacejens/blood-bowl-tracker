import { Module } from '@nestjs/common';

import { FillCharacteristicNamesService } from './fill-characteristic-names.service';
import { ManualBatchLayoutService } from './manual-batch-layout.service';
import { ManualBatchNameService } from './manual-batch-name.service';

/**
 * The manual-import batch layout and the fill entries' characteristic names,
 * shared by the importer, the planner and the review tools.
 */
@Module({
  providers: [
    ManualBatchNameService,
    ManualBatchLayoutService,
    FillCharacteristicNamesService,
  ],
  exports: [
    ManualBatchNameService,
    ManualBatchLayoutService,
    FillCharacteristicNamesService,
  ],
})
export class ManualBatchModule {}
