import type { UpsertCoach } from '@blood-bowl-tracker/api-contract';
import { Injectable } from '@nestjs/common';

import { createUpsertImportServiceBase } from './upsert-import-service-base';

@Injectable()
export class CoachesImportService extends createUpsertImportServiceBase({
  resource: (client) => client.coaches,
  // A record that only attaches an external id may be sent without a name, so
  // it is then named by its first external id.
  buildErrorMessage: (data: UpsertCoach, err) => {
    const label = data.name ?? data.externalIds.at(0)?.externalId;
    return `Failed to import coach "${String(label)}": ${err instanceof Error ? err.message : String(err)}`;
  },
}) {}
