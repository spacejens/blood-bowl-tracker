import type { UpsertSkill } from '@blood-bowl-tracker/api-contract';
import { Injectable } from '@nestjs/common';

import { createUpsertImportServiceBase } from './upsert-import-service-base';

/**
 * A skill is a bare name; its category lives on the skill x rules-set
 * association (see SkillRulesSetsImportService), so there is nothing to
 * upsert here beyond the name and its external ids.
 */
@Injectable()
export class SkillsImportService extends createUpsertImportServiceBase({
  resource: (client) => client.skills,
  // A record that only attaches an external id may be sent without a name, so
  // it is then named by its first external id.
  buildErrorMessage: (data: UpsertSkill, err) => {
    const label = data.name ?? data.externalIds.at(0)?.externalId;
    return `Failed to import skill "${String(label)}": ${err instanceof Error ? err.message : String(err)}`;
  },
}) {}
