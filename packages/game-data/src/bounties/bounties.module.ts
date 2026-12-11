import { Module } from '@nestjs/common';

import { BountiesService } from './bounties.service';
import { BountySettlementService } from './bounty-settlement.service';

@Module({
  providers: [BountiesService, BountySettlementService],
  exports: [BountiesService],
})
export class BountiesModule {}
