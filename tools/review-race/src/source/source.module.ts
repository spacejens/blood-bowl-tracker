import { ManualBatchModule } from '@blood-bowl-tracker/manual-batch';
import { BblMirrorReaderModule } from '@blood-bowl-tracker/read-bbl-mirror';
import { ReadTpFilesModule } from '@blood-bowl-tracker/read-tp-files';
import {
  LenientPropertyService,
  ManualBatchReaderService,
} from '@blood-bowl-tracker/review-harness';
import { Module } from '@nestjs/common';

import { BblMirrorReaderService } from './bbl-mirror-reader.service';
import { BblRawPositionPageService } from './bbl-raw-position-page.service';
import { BblRawRaceIndexService } from './bbl-raw-race-index.service';
import { BblSkillEntryService } from './bbl-skill-entry.service';
import { ManualRawDataService } from './manual-raw-data.service';
import { TpRawOfficialTeamsIndexService } from './tp-raw-official-teams-index.service';
import { TpSkillMasterNamesService } from './tp-skill-master-names.service';

/**
 * Reads each source's raw files. Loaders locate, decode and shape — every
 * judgement about what the values mean lives in a data-type module. None of
 * these services imports tools/import-bbl, tools/import-tp, tools/import-manual
 * or packages/parse-tp: a bug in shared parsing must not agree with itself
 * against the raw display.
 */
const SOURCES = [
  BblMirrorReaderService,
  BblRawPositionPageService,
  BblRawRaceIndexService,
  BblSkillEntryService,
  LenientPropertyService,
  ManualBatchReaderService,
  ManualRawDataService,
  TpRawOfficialTeamsIndexService,
  TpSkillMasterNamesService,
];

@Module({
  imports: [BblMirrorReaderModule, ManualBatchModule, ReadTpFilesModule],
  providers: SOURCES,
  exports: SOURCES,
})
export class SourceModule {}
