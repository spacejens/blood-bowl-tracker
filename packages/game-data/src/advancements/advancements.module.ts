import { GameRulesModule } from '@blood-bowl-tracker/game-rules';
import { Module } from '@nestjs/common';

import { PlayerSkillsModule } from '../player-skills/player-skills.module';
import { AdvancementCostsService } from './advancement-costs.service';
import { AdvancementOrderDeductionService } from './advancement-order-deduction.service';
import { AdvancementOrderSpendCheckService } from './advancement-order-spend-check.service';
import { AdvancementPricingModelService } from './advancement-pricing-model.service';
import { BblSkillSourceInferenceService } from './bbl-skill-source-inference.service';
import { ConfirmedAdvancementOrderRecheckService } from './confirmed-advancement-order-recheck.service';
import { PlayerPricingModelService } from './player-pricing-model.service';
import { StoredUnspentSppSettlementService } from './stored-unspent-spp-settlement.service';
import { UnspentSppService } from './unspent-spp.service';
import { UnspentSppCombinationService } from './unspent-spp-combination.service';
import { UnspentSppDecisionService } from './unspent-spp-decision.service';

/**
 * What advancements cost, in what order they were gained and what SPP is
 * left unspent. Earned SPP is SppModule, which imports this module; this
 * module never imports it.
 */
@Module({
  imports: [GameRulesModule, PlayerSkillsModule],
  providers: [
    AdvancementCostsService,
    AdvancementOrderDeductionService,
    AdvancementOrderSpendCheckService,
    AdvancementPricingModelService,
    BblSkillSourceInferenceService,
    ConfirmedAdvancementOrderRecheckService,
    PlayerPricingModelService,
    StoredUnspentSppSettlementService,
    UnspentSppCombinationService,
    UnspentSppDecisionService,
    UnspentSppService,
  ],
  exports: [
    AdvancementCostsService,
    AdvancementOrderDeductionService,
    AdvancementOrderSpendCheckService,
    AdvancementPricingModelService,
    BblSkillSourceInferenceService,
    ConfirmedAdvancementOrderRecheckService,
    PlayerPricingModelService,
    UnspentSppDecisionService,
    UnspentSppService,
  ],
})
export class AdvancementsModule {}
