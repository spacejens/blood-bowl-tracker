import { Module } from '@nestjs/common';

import { MatchOutcomeResolverService } from './match-outcome-resolver.service';
import { MatchOutcomesService } from './match-outcomes.service';
import { MatchesService } from './matches.service';
import { PlannedMatchesService } from './planned-matches.service';

@Module({
  providers: [
    MatchesService,
    MatchOutcomeResolverService,
    MatchOutcomesService,
    PlannedMatchesService,
  ],
  exports: [MatchesService, MatchOutcomesService, PlannedMatchesService],
})
export class MatchesModule {}
