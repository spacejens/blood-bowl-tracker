import { Module } from '@nestjs/common';

import { AdvancementsModule } from '../advancements/advancements.module';
import { PlayerSkillsModule } from '../player-skills/player-skills.module';
import { CuratedAdvancementOrderService } from './curated-advancement-order.service';
import { CuratedAdvancementOrderMatcherService } from './curated-advancement-order-matcher.service';

@Module({
  imports: [PlayerSkillsModule, AdvancementsModule],
  providers: [
    CuratedAdvancementOrderService,
    CuratedAdvancementOrderMatcherService,
  ],
  exports: [CuratedAdvancementOrderService],
})
export class CuratedAdvancementOrderModule {}
