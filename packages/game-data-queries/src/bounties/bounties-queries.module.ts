import { Module } from '@nestjs/common';

import { BountiesQueriesService } from './bounties-queries.service';

@Module({
  providers: [BountiesQueriesService],
  exports: [BountiesQueriesService],
})
export class BountiesQueriesModule {}
