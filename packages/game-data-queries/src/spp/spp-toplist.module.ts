import { MatchScopeFilterModule } from '@blood-bowl-tracker/game-data';
import { Module } from '@nestjs/common';

import { SppToplistService } from './spp-toplist.service';

@Module({
  imports: [MatchScopeFilterModule],
  providers: [SppToplistService],
  exports: [SppToplistService],
})
export class SppToplistModule {}
