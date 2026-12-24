import { MatchScopeFilterModule } from '@blood-bowl-tracker/game-data';
import { Module } from '@nestjs/common';

import { FoulsSufferedCountsService } from './fouls-suffered-counts.service';

@Module({
  imports: [MatchScopeFilterModule],
  providers: [FoulsSufferedCountsService],
  exports: [FoulsSufferedCountsService],
})
export class FoulsSufferedCountsModule {}
