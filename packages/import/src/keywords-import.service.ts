import type { UpsertKeyword } from '@blood-bowl-tracker/api-contract';
import { Injectable } from '@nestjs/common';

import { createUpsertImportServiceBase } from './upsert-import-service-base';

/** A keyword is a name and a kind. */
@Injectable()
export class KeywordsImportService extends createUpsertImportServiceBase({
  resource: (client) => client.keywords,
  // A record that only attaches an external id may be sent without a name, so
  // it is then named by its first external id.
  buildErrorMessage: (data: UpsertKeyword, err) => {
    const label = data.name ?? data.externalIds.at(0)?.externalId;
    return `Failed to import keyword "${String(label)}": ${err instanceof Error ? err.message : String(err)}`;
  },
}) {}
