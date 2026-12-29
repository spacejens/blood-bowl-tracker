import { Module } from '@nestjs/common';

import { LikePatternModule } from '../shared/like-pattern.module';
import { MatchFeatRulesService } from './match-feat-rules.service';
import { MatchFeatsService } from './match-feats.service';
import { NominationCandidatesService } from './nomination-candidates.service';
import { NominationsQueriesService } from './nominations-queries.service';

@Module({
  imports: [LikePatternModule],
  providers: [
    MatchFeatRulesService,
    MatchFeatsService,
    NominationCandidatesService,
    NominationsQueriesService,
  ],
  exports: [
    MatchFeatsService,
    NominationCandidatesService,
    NominationsQueriesService,
  ],
})
export class NominationsQueriesModule {}
