import { AdvancementsModule } from '@blood-bowl-tracker/game-data';
import { Module } from '@nestjs/common';

import { CharacteristicAdvancementsQueriesService } from './characteristic-advancements-queries.service';
import { PlayerPricingModelService } from './player-pricing-model.service';
import { PlayerUnspentSppService } from './player-unspent-spp.service';
import { StoredUnspentSppSettlementService } from './stored-unspent-spp-settlement.service';

@Module({
  imports: [AdvancementsModule],
  providers: [
    CharacteristicAdvancementsQueriesService,
    PlayerPricingModelService,
    PlayerUnspentSppService,
    StoredUnspentSppSettlementService,
  ],
  exports: [
    CharacteristicAdvancementsQueriesService,
    PlayerPricingModelService,
    PlayerUnspentSppService,
  ],
})
export class AdvancementsQueriesModule {}
