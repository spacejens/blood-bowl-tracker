import { Module } from '@nestjs/common';

import { AdvancementsModule } from '../advancements/advancements.module';
import { MatchScopeFilterModule } from '../shared/match-scope-filter.module';
import { SppAdjustmentsService } from './spp-adjustments.service';
import { SppAwardValuesService } from './spp-award-values.service';
import { SppEventCountsService } from './spp-event-counts.service';
import { SppForcedRateService } from './spp-forced-rate.service';
import { SppOngoingEstimateService } from './spp-ongoing-estimate.service';
import { SppTotalsService } from './spp-totals.service';

/**
 * Earned SPP: award values, totals and adjustments. Imports
 * AdvancementsModule because the closing SPP sync (SppAdjustmentsService)
 * also settles unspent SPP, skill sources and confirmed orders.
 */
@Module({
  imports: [AdvancementsModule, MatchScopeFilterModule],
  providers: [
    SppAdjustmentsService,
    SppAwardValuesService,
    SppEventCountsService,
    SppForcedRateService,
    SppOngoingEstimateService,
    SppTotalsService,
  ],
  exports: [SppAdjustmentsService, SppAwardValuesService, SppTotalsService],
})
export class SppModule {}
