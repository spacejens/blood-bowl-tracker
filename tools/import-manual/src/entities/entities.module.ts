import { ImportModule } from '@blood-bowl-tracker/import';
import { ManualBatchModule } from '@blood-bowl-tracker/manual-batch';
import { Module } from '@nestjs/common';

import { ReferenceResolverService } from '../references/reference-resolver.service';
import { AdvancementCostsProcessor } from './advancement-costs.processor';
import { CoachesProcessor } from './coaches.processor';
import { CompetitionGroupsProcessor } from './competition-groups.processor';
import { CompetitionsProcessor } from './competitions.processor';
import { ErasProcessor } from './eras.processor';
import { ExternalSystemsProcessor } from './external-systems.processor';
import { IncompletePlayerFillsProcessor } from './incomplete-player-fills.processor';
import { KeywordsProcessor } from './keywords.processor';
import { LastingInjuryRepairsProcessor } from './lasting-injury-repairs.processor';
import { LeaguesProcessor } from './leagues.processor';
import { PlayerAdvancementOrdersProcessor } from './player-advancement-orders.processor';
import { PositionRulesSetSkillCategoriesProcessor } from './position-rules-set-skill-categories.processor';
import { PositionRulesSetSkillsProcessor } from './position-rules-set-skills.processor';
import { PositionRulesSetsProcessor } from './position-rules-sets.processor';
import { PositionsProcessor } from './positions.processor';
import { RacesProcessor } from './races.processor';
import { RulesSetsProcessor } from './rules-sets.processor';
import { SkillRulesSetsProcessor } from './skill-rules-sets.processor';
import { SkillsProcessor } from './skills.processor';
import { SppAwardValuesProcessor } from './spp-award-values.processor';
import { TeamsProcessor } from './teams.processor';
import { TrophiesProcessor } from './trophies.processor';
import { TrophyAwardsProcessor } from './trophy-awards.processor';

const processors = [
  ExternalSystemsProcessor,
  RulesSetsProcessor,
  SkillsProcessor,
  SkillRulesSetsProcessor,
  KeywordsProcessor,
  LeaguesProcessor,
  ErasProcessor,
  RacesProcessor,
  PositionsProcessor,
  PositionRulesSetsProcessor,
  PositionRulesSetSkillsProcessor,
  PositionRulesSetSkillCategoriesProcessor,
  CoachesProcessor,
  TeamsProcessor,
  CompetitionGroupsProcessor,
  CompetitionsProcessor,
  SppAwardValuesProcessor,
  AdvancementCostsProcessor,
  TrophiesProcessor,
  TrophyAwardsProcessor,
  PlayerAdvancementOrdersProcessor,
  IncompletePlayerFillsProcessor,
  LastingInjuryRepairsProcessor,
];

@Module({
  imports: [ImportModule, ManualBatchModule],
  providers: [...processors, ReferenceResolverService],
  exports: processors,
})
export class EntitiesModule {}
