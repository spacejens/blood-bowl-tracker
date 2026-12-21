import { Module } from '@nestjs/common';

import { BountiesService } from './bounties.service';
import { BountySettlementService } from './bounty-settlement.service';
import { BountySettlementRulesService } from './bounty-settlement-rules.service';

@Module({
  providers: [
    BountiesService,
    BountySettlementService,
    BountySettlementRulesService,
  ],
  exports: [BountiesService, BountySettlementRulesService],
})
export class BountiesModule {}
