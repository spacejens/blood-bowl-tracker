import { AdvancementsModule } from '@blood-bowl-tracker/game-data';
import { Module } from '@nestjs/common';

import { CharacteristicAdvancementsQueriesService } from './characteristic-advancements-queries.service';
import { PlayerPricingModelService } from './player-pricing-model.service';

@Module({
  imports: [AdvancementsModule],
  providers: [
    CharacteristicAdvancementsQueriesService,
    PlayerPricingModelService,
  ],
  exports: [
    CharacteristicAdvancementsQueriesService,
    PlayerPricingModelService,
  ],
})
export class AdvancementsQueriesModule {}
