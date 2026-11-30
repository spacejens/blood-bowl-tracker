import { MatchScopeFilterModule } from '@blood-bowl-tracker/game-data';
import { Module } from '@nestjs/common';

import { SppInMatchService } from './spp-in-match.service';

@Module({
  imports: [MatchScopeFilterModule],
  providers: [SppInMatchService],
  exports: [SppInMatchService],
})
export class SppInMatchModule {}
