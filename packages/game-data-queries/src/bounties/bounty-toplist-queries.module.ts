import { Module } from '@nestjs/common';

import { BountyToplistQueriesService } from './bounty-toplist-queries.service';

@Module({
  providers: [BountyToplistQueriesService],
  exports: [BountyToplistQueriesService],
})
export class BountyToplistQueriesModule {}
