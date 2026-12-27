import type { UpsertRace } from '@blood-bowl-tracker/api-contract';
import { Injectable } from '@nestjs/common';

import { createUpsertImportServiceBase } from './upsert-import-service-base';

@Injectable()
export class RacesImportService extends createUpsertImportServiceBase({
  resource: (client) => client.races,
  // A record that only attaches an external id may be sent without a name, so
  // it is then named by its first external id.
  buildErrorMessage: (data: UpsertRace, err) => {
    const label = data.name ?? data.externalIds.at(0)?.externalId;
    return `Failed to import race "${String(label)}": ${err instanceof Error ? err.message : String(err)}`;
  },
}) {}
