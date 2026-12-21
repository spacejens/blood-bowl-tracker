import { BblMirrorReaderModule } from '@blood-bowl-tracker/read-bbl-mirror';
import { ReadTpFilesModule } from '@blood-bowl-tracker/read-tp-files';
import { LenientPropertyService } from '@blood-bowl-tracker/review-harness';
import { Module } from '@nestjs/common';

import { BblRawPageLoaderService } from './bbl-raw-page-loader.service';
import { TpRawMatchFileLoaderService } from './tp-raw-match-file-loader.service';
import { TpRawPlayerNameResolverService } from './tp-raw-player-name-resolver.service';

@Module({
  imports: [BblMirrorReaderModule, ReadTpFilesModule],
  providers: [
    BblRawPageLoaderService,
    LenientPropertyService,
    TpRawMatchFileLoaderService,
    TpRawPlayerNameResolverService,
  ],
  exports: [
    BblRawPageLoaderService,
    LenientPropertyService,
    TpRawMatchFileLoaderService,
    TpRawPlayerNameResolverService,
  ],
})
export class SourceModule {}
