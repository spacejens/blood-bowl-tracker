import type { ApiClient } from '@blood-bowl-tracker/api-client';
import { API_CLIENT, ApiClientModule } from '@blood-bowl-tracker/api-client';
import {
  CompetitionTypeService,
  ImportResultService,
  NameExternalIdService,
  UpsertRecorderService,
} from '@blood-bowl-tracker/import-shared';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';
import { mockDeep } from 'vitest-mock-extended';

import { AdvancementCostsImportService } from './advancement-costs-import.service';
import { ApiUnreachableAbortService } from './api-unreachable-abort.service';
import { BatchBufferService } from './batch-buffer.service';
import { BountiesImportService } from './bounties-import.service';
import { CoachesImportService } from './coaches-import.service';
import { CompetitionGroupsImportService } from './competition-groups-import.service';
import { CompetitionsImportService } from './competitions-import.service';
import { ErasImportService } from './eras-import.service';
import { ExternalIdResolverService } from './external-id-resolver.service';
import { ExternalSystemBootstrapService } from './external-system-bootstrap.service';
import { ExternalSystemsImportService } from './external-systems-import.service';
import { ImportModule } from './import.module';
import { ImportRunSummaryService } from './import-run-summary.service';
import { ImportRunnerService } from './import-runner.service';
import { KeywordsImportService } from './keywords-import.service';
import { LeaguesImportService } from './leagues-import.service';
import { MatchDateRangeService } from './match-date-range.service';
import { MatchEventsImportService } from './match-events-import.service';
import { MatchOutcomesImportService } from './match-outcomes-import.service';
import { MatchesImportService } from './matches-import.service';
import { PlayerLookupService } from './player-lookup.service';
import { PlayersImportService } from './players-import.service';
import { PositionRulesSetKeywordsImportService } from './position-rules-set-keywords-import.service';
import { PositionRulesSetSkillCategoriesImportService } from './position-rules-set-skill-categories-import.service';
import { PositionRulesSetSkillsImportService } from './position-rules-set-skills-import.service';
import { PositionRulesSetsImportService } from './position-rules-sets-import.service';
import { PositionsImportService } from './positions-import.service';
import { RacesImportService } from './races-import.service';
import { ReferenceLookupService } from './reference-lookup.service';
import { ResolvedReferencesService } from './resolved-references.service';
import { RulesSetsImportService } from './rules-sets-import.service';
import { SkillRulesSetsImportService } from './skill-rules-sets-import.service';
import { SkillsImportService } from './skills-import.service';
import { SppAdjustmentsImportService } from './spp-adjustments-import.service';
import { SppAwardValuesImportService } from './spp-award-values-import.service';
import { StartingSkillsImportService } from './starting-skills-import.service';
import { TeamsImportService } from './teams-import.service';
import { TrophiesImportService } from './trophies-import.service';
import { TrophyAwardsImportService } from './trophy-awards-import.service';

const providers = [
  ApiUnreachableAbortService,
  ImportRunnerService,
  ImportRunSummaryService,
  ImportResultService,
  CompetitionTypeService,
  UpsertRecorderService,
  BatchBufferService,
  BountiesImportService,
  CoachesImportService,
  CompetitionGroupsImportService,
  CompetitionsImportService,
  LeaguesImportService,
  MatchEventsImportService,
  MatchOutcomesImportService,
  MatchesImportService,
  MatchDateRangeService,
  NameExternalIdService,
  KeywordsImportService,
  PlayersImportService,
  PlayerLookupService,
  PositionRulesSetKeywordsImportService,
  PositionRulesSetsImportService,
  PositionRulesSetSkillCategoriesImportService,
  PositionRulesSetSkillsImportService,
  PositionsImportService,
  RacesImportService,
  ExternalSystemsImportService,
  ExternalSystemBootstrapService,
  ExternalIdResolverService,
  ReferenceLookupService,
  ResolvedReferencesService,
  RulesSetsImportService,
  SkillRulesSetsImportService,
  SkillsImportService,
  SppAdjustmentsImportService,
  AdvancementCostsImportService,
  SppAwardValuesImportService,
  StartingSkillsImportService,
  ErasImportService,
  TeamsImportService,
  TrophiesImportService,
  TrophyAwardsImportService,
];

describe('ImportModule', () => {
  it('composes every exported service with its real dependencies wired', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        ApiClientModule.forRoot({
          baseUrl: 'http://localhost:3000',
          apiToken: 'a-token',
        }),
        ImportModule,
      ],
    })
      .overrideProvider(API_CLIENT)
      .useValue(mockDeep<ApiClient>())
      .compile();

    for (const provider of providers) {
      expect(moduleRef.get(provider)).toBeInstanceOf(provider);
    }
  });
});
