import { MatchScopeFilterModule } from '@blood-bowl-tracker/game-data';
import { Module } from '@nestjs/common';

import { OnThisDateScheduledMatchesService } from './on-this-date-scheduled-matches.service';

@Module({
  imports: [MatchScopeFilterModule],
  providers: [OnThisDateScheduledMatchesService],
  exports: [OnThisDateScheduledMatchesService],
})
export class OnThisDateScheduledMatchesModule {}
