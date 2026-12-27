import type { UpsertTeam } from '@blood-bowl-tracker/api-contract';
import { Injectable } from '@nestjs/common';

import { createUpsertImportServiceBase } from './upsert-import-service-base';

@Injectable()
export class TeamsImportService extends createUpsertImportServiceBase({
  resource: (client) => client.teams,
  // A record that only attaches an external id may be sent without a name, so
  // it is then named by its first external id.
  buildErrorMessage: (data: UpsertTeam, err) => {
    const label = data.name ?? data.externalIds.at(0)?.externalId;
    return `Failed to import team "${String(label)}": ${err instanceof Error ? err.message : String(err)}`;
  },
}) {}
