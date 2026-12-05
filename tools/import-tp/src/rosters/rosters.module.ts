import { ImportModule } from '@blood-bowl-tracker/import';
import { ParseTpModule } from '@blood-bowl-tracker/parse-tp';
import { Module } from '@nestjs/common';

import { SourceModule } from '../source/source.module';
import { TpMatchEmbeddedPlayerFreshnessService } from './tp-match-embedded-player-freshness.service';
import { TpRosterFilesImportService } from './tp-roster-files-import.service';
import { TpRosterPlayerFactsService } from './tp-roster-player-facts.service';

@Module({
  imports: [ImportModule, SourceModule, ParseTpModule],
  providers: [
    TpRosterFilesImportService,
    TpRosterPlayerFactsService,
    TpMatchEmbeddedPlayerFreshnessService,
  ],
  exports: [
    TpRosterFilesImportService,
    TpRosterPlayerFactsService,
    TpMatchEmbeddedPlayerFreshnessService,
  ],
})
export class RostersModule {}
