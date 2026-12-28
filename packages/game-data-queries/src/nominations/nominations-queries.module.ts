import { Module } from '@nestjs/common';

import { LikePatternModule } from '../shared/like-pattern.module';
import { NominationCandidatesService } from './nomination-candidates.service';
import { NominationsQueriesService } from './nominations-queries.service';

@Module({
  imports: [LikePatternModule],
  providers: [NominationCandidatesService, NominationsQueriesService],
  exports: [NominationCandidatesService, NominationsQueriesService],
})
export class NominationsQueriesModule {}
