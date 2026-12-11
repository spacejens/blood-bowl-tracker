import { Module } from '@nestjs/common';

import { LikePatternModule } from '../shared/like-pattern.module';
import { BountiesQueriesService } from './bounties-queries.service';

@Module({
  imports: [LikePatternModule],
  providers: [BountiesQueriesService],
  exports: [BountiesQueriesService],
})
export class BountiesQueriesModule {}
