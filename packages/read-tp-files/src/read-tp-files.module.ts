import { Module } from '@nestjs/common';

import { TpFileNameService } from './tp-file-name.service';
import { TpFilesReaderService } from './tp-files-reader.service';
import { TpIdOrderService } from './tp-id-order.service';

@Module({
  providers: [TpFileNameService, TpFilesReaderService, TpIdOrderService],
  exports: [TpFileNameService, TpFilesReaderService, TpIdOrderService],
})
export class ReadTpFilesModule {}
