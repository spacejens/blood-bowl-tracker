import type {
  SyncPositionRaceEras,
  SyncPositionRaceErasResult,
  UpsertPosition,
} from '@blood-bowl-tracker/api-contract';
import { Injectable } from '@nestjs/common';

import type { ImportError } from './types';
import { createUpsertImportServiceBase } from './upsert-import-service-base';

@Injectable()
export class PositionsImportService extends createUpsertImportServiceBase({
  resource: (client) => client.positions,
  // A record that only attaches an external id may be sent without a name, so
  // it is then named by its first external id.
  buildErrorMessage: (data: UpsertPosition, err) => {
    const label = data.name ?? data.externalIds.at(0)?.externalId;
    return `Failed to import position "${String(label)}": ${err instanceof Error ? err.message : String(err)}`;
  },
}) {
  syncRaceEras(
    data: SyncPositionRaceEras,
    errors: ImportError[],
  ): Promise<SyncPositionRaceErasResult | undefined> {
    return this.importRunner.recordUpsertResult({
      upsert: () => this.client.positions.syncRaceEras(data),
      item: data,
      errors,
      buildErrorMessage: (err) =>
        `Failed to sync race eras for position ${data.positionId}: ${err instanceof Error ? err.message : String(err)}`,
    });
  }
}
