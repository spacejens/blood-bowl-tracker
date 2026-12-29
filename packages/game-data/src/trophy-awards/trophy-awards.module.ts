import { Module } from '@nestjs/common';

import { AdvancementsModule } from '../advancements/advancements.module';
import { PlayerSkillsModule } from '../player-skills/player-skills.module';
import { MatchScopeFilterModule } from '../shared/match-scope-filter.module';
import { MaxCountTrophyRuleService } from './max-count-trophy-rule.service';
import { MaxSppSumTrophyRuleService } from './max-spp-sum-trophy-rule.service';
import { MaxTrophyLeadersService } from './max-trophy-leaders.service';
import { MissingTrophyAwardsService } from './missing-trophy-awards.service';
import { SeasonLeadersService } from './season-leaders.service';
import { CareerThresholdTrophyRuleService } from './threshold-trophy-rule.service';
import { TrophyAwardsService } from './trophy-awards.service';
import { TrophyRuleEventTypeFilterService } from './trophy-rule-event-type-filter.service';
import { TrophyRulePositionFilterService } from './trophy-rule-position-filter.service';
import { TrophyRulesService } from './trophy-rules.service';
import { TrophyTiedWinnersService } from './trophy-tied-winners.service';

@Module({
  imports: [MatchScopeFilterModule, PlayerSkillsModule, AdvancementsModule],
  providers: [
    TrophyAwardsService,
    TrophyRuleEventTypeFilterService,
    TrophyRulePositionFilterService,
    TrophyTiedWinnersService,
    TrophyRulesService,
    MaxTrophyLeadersService,
    MaxCountTrophyRuleService,
    MaxSppSumTrophyRuleService,
    CareerThresholdTrophyRuleService,
    MissingTrophyAwardsService,
    SeasonLeadersService,
  ],
  exports: [
    TrophyAwardsService,
    MissingTrophyAwardsService,
    SeasonLeadersService,
  ],
})
export class TrophyAwardsModule {}
