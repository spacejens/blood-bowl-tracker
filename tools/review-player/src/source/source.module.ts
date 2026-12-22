import { ManualBatchModule } from '@blood-bowl-tracker/manual-batch';
import { BblMirrorReaderModule } from '@blood-bowl-tracker/read-bbl-mirror';
import { ReadTpFilesModule } from '@blood-bowl-tracker/read-tp-files';
import {
  LenientPropertyService,
  ManualBatchReaderService,
} from '@blood-bowl-tracker/review-harness';
import { Module } from '@nestjs/common';

import { BblPlayerAdvancementsReaderService } from './bbl-player-advancements-reader.service';
import { BblPlayerSkillsCellService } from './bbl-player-skills-cell.service';
import { BblRawPlayerPageLoaderService } from './bbl-raw-player-page-loader.service';
import { BblUnspentSppReaderService } from './bbl-unspent-spp-reader.service';
import { ManualRawKeywordsService } from './manual-raw-keywords.service';
import { TpAttributeModifiersReaderService } from './tp-attribute-modifiers-reader.service';
import { TpMatchRecencyService } from './tp-match-recency.service';
import { TpRawPlayerIndexService } from './tp-raw-player-index.service';
import { TpRawPlayerSkillsIndexService } from './tp-raw-player-skills-index.service';
import { TpSkillMasterNamesService } from './tp-skill-master-names.service';

/**
 * Reads each source's downloaded raw files. Loaders only locate and decode —
 * every interpretation of what they return lives in a data-type module.
 */
@Module({
  imports: [BblMirrorReaderModule, ManualBatchModule, ReadTpFilesModule],
  providers: [
    BblRawPlayerPageLoaderService,
    BblPlayerSkillsCellService,
    BblPlayerAdvancementsReaderService,
    BblUnspentSppReaderService,
    LenientPropertyService,
    ManualBatchReaderService,
    ManualRawKeywordsService,
    TpAttributeModifiersReaderService,
    TpMatchRecencyService,
    TpRawPlayerIndexService,
    TpRawPlayerSkillsIndexService,
    TpSkillMasterNamesService,
  ],
  exports: [
    BblRawPlayerPageLoaderService,
    BblPlayerSkillsCellService,
    BblPlayerAdvancementsReaderService,
    BblUnspentSppReaderService,
    ManualRawKeywordsService,
    TpRawPlayerIndexService,
    TpRawPlayerSkillsIndexService,
    TpSkillMasterNamesService,
  ],
})
export class SourceModule {}
