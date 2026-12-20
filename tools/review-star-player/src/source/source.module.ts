import { ManualBatchModule } from '@blood-bowl-tracker/manual-batch';
import { BblMirrorReaderModule } from '@blood-bowl-tracker/read-bbl-mirror';
import { ReadTpFilesModule } from '@blood-bowl-tracker/read-tp-files';
import {
  LenientPropertyService,
  ManualBatchReaderService,
} from '@blood-bowl-tracker/review-harness';
import { Module } from '@nestjs/common';

import { NameMatcherModule } from '../shared/name-matcher.module';
import { BblMirrorReaderService } from './bbl-mirror-reader.service';
import { BblRawStarPlayerPageService } from './bbl-raw-star-player-page.service';
import { BblSkillEntryService } from './bbl-skill-entry.service';
import { ManualRawDataService } from './manual-raw-data.service';
import { TpRawStarPlayerIndexService } from './tp-raw-star-player-index.service';
import { TpSkillMasterNamesService } from './tp-skill-master-names.service';

/**
 * Reads each source's raw files. Loaders locate, decode and shape — every
 * judgement about what the values mean lives in a data-type module. None of
 * these services imports tools/import-bbl, tools/import-tp,
 * tools/import-manual or packages/parse-tp: a bug in shared parsing must not
 * agree with itself against the raw display.
 *
 * Gets `StarPlayerNameMatcherService` from `NameMatcherModule` rather than
 * from `SharedModule` — `SharedModule` imports this module (for
 * `StarSourceLookupService`), so importing `SharedModule` back would cycle.
 * `NameMatcherModule` has no such dependency, so both this module and
 * `SharedModule` import it directly and share the same instance — no more
 * duplicate provider registration.
 */
const SOURCES = [
  BblMirrorReaderService,
  BblRawStarPlayerPageService,
  BblSkillEntryService,
  LenientPropertyService,
  ManualBatchReaderService,
  ManualRawDataService,
  TpRawStarPlayerIndexService,
  TpSkillMasterNamesService,
];

@Module({
  imports: [
    BblMirrorReaderModule,
    ManualBatchModule,
    ReadTpFilesModule,
    NameMatcherModule,
  ],
  providers: SOURCES,
  exports: [...SOURCES, NameMatcherModule],
})
export class SourceModule {}
