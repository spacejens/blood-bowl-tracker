import { GameRulesModule } from '@blood-bowl-tracker/game-rules';
import { ImportModule } from '@blood-bowl-tracker/import';
import { Module } from '@nestjs/common';

import { SourceModule } from '../source/source.module';
import { BblBountiesImportService } from './bbl-bounties-import.service';
import { BblBountyKillerService } from './bbl-bounty-killer.service';
import { BblBountyTeamEraService } from './bbl-bounty-team-era.service';
import { BountyPageParser } from './bounty-page-parser';

@Module({
  imports: [SourceModule, ImportModule, GameRulesModule],
  providers: [
    BountyPageParser,
    BblBountyKillerService,
    BblBountyTeamEraService,
    BblBountiesImportService,
  ],
  exports: [BblBountiesImportService, BountyPageParser],
})
export class BountiesModule {}
