import { Module } from '@nestjs/common';

import { AdvancementKindCandidatesService } from './advancements/advancement-kind-candidates.service';
import { AdvancementSpendRangeService } from './advancements/advancement-spend-range.service';
import { ReportedAdvancementPricingService } from './advancements/reported-advancement-pricing.service';
import { CharacteristicDirectionService } from './characteristics/characteristic-direction.service';
import { EraEndDateService } from './eras/era-end-date.service';
import { LastingReductionService } from './lasting-reductions/lasting-reduction.service';

@Module({
  providers: [
    AdvancementKindCandidatesService,
    AdvancementSpendRangeService,
    CharacteristicDirectionService,
    EraEndDateService,
    LastingReductionService,
    ReportedAdvancementPricingService,
  ],
  exports: [
    AdvancementKindCandidatesService,
    AdvancementSpendRangeService,
    CharacteristicDirectionService,
    EraEndDateService,
    LastingReductionService,
    ReportedAdvancementPricingService,
  ],
})
export class GameRulesModule {}
