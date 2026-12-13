import {
  CompetitionsService,
  ExternalSystemsService,
} from '@blood-bowl-tracker/game-data';
import { Injectable } from '@nestjs/common';

/** Options for {@link TpCompetitionSlugLookupService.isImported}. */
export interface IsCompetitionImportedOptions {
  /** The tournament, as named in TP's frontend URLs. */
  tournamentSlug: string;
  /** The name TP's external system is registered under. */
  externalSystemName: string;
}

/**
 * Tells whether a TP competition was already imported, by its slug: the
 * second TP external id every TP competition import records. Reads only the
 * database, never TP.
 */
@Injectable()
export class TpCompetitionSlugLookupService {
  constructor(
    private readonly externalSystems: ExternalSystemsService,
    private readonly competitions: CompetitionsService,
  ) {}

  async isImported({
    tournamentSlug,
    externalSystemName,
  }: IsCompetitionImportedOptions): Promise<boolean> {
    const { system } = await this.externalSystems.upsert({
      name: externalSystemName,
      category: 'imported_data_source',
    });
    const competition = await this.competitions.resolve({
      externalSystemId: system.id,
      externalId: tournamentSlug,
    });
    return competition.found;
  }
}
