import { ImportModule } from '@blood-bowl-tracker/import';
import { ParseTpModule } from '@blood-bowl-tracker/parse-tp';
import { Module } from '@nestjs/common';

import { SourceModule } from '../source/source.module';
import { TpMatchFilesImportService } from './tp-match-files-import.service';

@Module({
  // SourceModule supplies TpSourceReader, ImportModule supplies
  // ImportRunnerService and ImportResultService, and ParseTpModule supplies
  // TpIdShapeService.
  imports: [ImportModule, ParseTpModule, SourceModule],
  providers: [TpMatchFilesImportService],
  exports: [TpMatchFilesImportService],
})
export class MatchFilesModule {}
