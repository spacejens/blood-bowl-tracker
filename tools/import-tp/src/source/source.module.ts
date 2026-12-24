import { ImportModule } from '@blood-bowl-tracker/import';
import { ParseTpModule } from '@blood-bowl-tracker/parse-tp';
import { ReadTpFilesModule } from '@blood-bowl-tracker/read-tp-files';
import { Module } from '@nestjs/common';

import { EraDataConfigModule } from '../eras/era-data-config.module';
import { OfficialTeamsCollectionService } from './official-teams-collection.service';
import { RosterCollectionService } from './roster-collection.service';
import { SkillMasterNameCollectionService } from './skill-master-name-collection.service';
import { SourceConfigService } from './source-config.service';
import { TpSourceReader } from './tp-source-reader';
import { UnreadableFileErrorService } from './unreadable-file-error.service';

@Module({
  imports: [
    EraDataConfigModule,
    ParseTpModule,
    ImportModule,
    ReadTpFilesModule,
  ],
  providers: [
    SourceConfigService,
    TpSourceReader,
    RosterCollectionService,
    OfficialTeamsCollectionService,
    SkillMasterNameCollectionService,
    UnreadableFileErrorService,
  ],
  exports: [
    SourceConfigService,
    TpSourceReader,
    RosterCollectionService,
    OfficialTeamsCollectionService,
    SkillMasterNameCollectionService,
    UnreadableFileErrorService,
  ],
})
export class SourceModule {}
