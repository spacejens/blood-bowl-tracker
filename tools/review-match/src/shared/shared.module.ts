import {
  ExternalSystemLookupService,
  HtmlService,
} from '@blood-bowl-tracker/review-harness';
import { Module } from '@nestjs/common';

import { MatchCategoryLabelService } from './match-category-label.service';
import { MatchExternalIdsAggregateService } from './match-external-ids-aggregate.service';

/**
 * Cross-cutting services both the harness and every data-type module use.
 * Keeping them here (rather than in the harness) is what lets the harness
 * import data-type modules without a cycle. `HtmlService` and
 * `ExternalSystemLookupService` come from `@blood-bowl-tracker/review-harness`;
 * they are still provided here so every data-type module injects them through
 * this one module, alongside this tool's own cross-cutting services.
 */
@Module({
  providers: [
    ExternalSystemLookupService,
    HtmlService,
    MatchCategoryLabelService,
    MatchExternalIdsAggregateService,
  ],
  exports: [
    ExternalSystemLookupService,
    HtmlService,
    MatchCategoryLabelService,
    MatchExternalIdsAggregateService,
  ],
})
export class SharedModule {}
