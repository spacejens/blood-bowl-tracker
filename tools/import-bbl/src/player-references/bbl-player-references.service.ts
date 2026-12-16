import type { ImportError, ImportResult } from '@blood-bowl-tracker/import';
import {
  BBL_EXTERNAL_SYSTEM_NAME,
  ExternalSystemBootstrapService,
  ImportResultService,
  PlayerLookupService,
} from '@blood-bowl-tracker/import';
import { Injectable } from '@nestjs/common';

import { BblReferencedPidsService } from './bbl-referenced-pids.service';

/** Each player's database id, team era and era, keyed by BBL pid. */
export interface BblPlayerReferences {
  playerIdsByPid: Map<string, number>;
  teamEraIdsByPid: Map<string, number>;
  /** The era of the player's team era. */
  eraIdsByPid: Map<string, number>;
}

/**
 * Completes the players step's pid maps with players already in the database,
 * so that match events, bounties and trophy awards link a player the run did
 * not upsert, for example one whose team failed to import this time.
 *
 * Entries the run imported are kept as they are, since they are the freshest.
 * Only pids those steps will actually read (`BblReferencedPidsService`) and
 * the run did not import are looked up, in batches. A pid found nowhere stays
 * absent, so each consumer's own "not imported" warning or skip still fires
 * for a genuinely unknown player. Writes nothing, so it always reports zero
 * imported records.
 */
@Injectable()
export class BblPlayerReferencesService {
  constructor(
    private readonly referencedPids: BblReferencedPidsService,
    private readonly playerLookup: PlayerLookupService,
    private readonly externalSystemBootstrap: ExternalSystemBootstrapService,
    private readonly importResults: ImportResultService,
  ) {}

  async completePlayerReferences(
    imported: BblPlayerReferences,
  ): Promise<BblPlayerReferences & { result: ImportResult }> {
    const errors: ImportError[] = [];
    const references: BblPlayerReferences = {
      playerIdsByPid: new Map(imported.playerIdsByPid),
      teamEraIdsByPid: new Map(imported.teamEraIdsByPid),
      eraIdsByPid: new Map(imported.eraIdsByPid),
    };
    const neededPids = [...(await this.referencedPids.collect(errors))].filter(
      (pid) => !imported.playerIdsByPid.has(pid),
    );
    if (neededPids.length > 0) {
      await this.addFromDatabase({ neededPids, references, errors });
    }
    return {
      ...references,
      result: this.importResults.result({ imported: 0, errors }),
    };
  }

  private async addFromDatabase({
    neededPids,
    references,
    errors,
  }: {
    neededPids: string[];
    references: BblPlayerReferences;
    errors: ImportError[];
  }): Promise<void> {
    const bootstrap = await this.externalSystemBootstrap.bootstrap(
      [{ name: BBL_EXTERNAL_SYSTEM_NAME, category: 'imported_data_source' }],
      'Failed to upsert external system: ',
    );
    if (!bootstrap.ok) {
      errors.push(bootstrap.error);
      return;
    }
    const [bblSystemId] = bootstrap.ids;
    const found = await this.playerLookup.lookupMany(
      neededPids.map((pid) => ({
        externalSystemId: bblSystemId,
        externalId: pid,
      })),
      errors,
    );
    neededPids.forEach((pid, index) => {
      const player = found[index];
      if (player === undefined) {
        return;
      }
      references.playerIdsByPid.set(pid, player.id);
      references.teamEraIdsByPid.set(pid, player.teamEraId);
      references.eraIdsByPid.set(pid, player.eraId);
    });
  }
}
