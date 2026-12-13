import {
  CompetitionsService,
  ExternalSystemsService,
} from '@blood-bowl-tracker/game-data';
import { Injectable } from '@nestjs/common';

/** Options for {@link TpCompetitionSlugLookupService.isImportedWithTeams}. */
export interface IsCompetitionImportedOptions {
  /** The tournament, as named in TP's frontend URLs. */
  tournamentSlug: string;
  /** The name TP's external system is registered under. */
  externalSystemName: string;
}

/**
 * Tells whether a TP competition was already imported with its teams: its
 * slug (the second TP external id every TP competition import records) is
 * stored and the competition has teams. A competition stored without teams
 * still waits for its registered teams. Reads only the database, never TP.
 */
@Injectable()
export class TpCompetitionSlugLookupService {
  constructor(
    private readonly externalSystems: ExternalSystemsService,
    private readonly competitions: CompetitionsService,
  ) {}

  async isImportedWithTeams({
    tournamentSlug,
    externalSystemName,
  }: IsCompetitionImportedOptions): Promise<boolean> {
    // Upserting the system is intentional: the import creates the same row
    // anyway, and ExternalSystemsService has no lookup that does not create.
    const { system } = await this.externalSystems.upsert({
      name: externalSystemName,
      category: 'imported_data_source',
    });
    const competition = await this.competitions.resolve({
      externalSystemId: system.id,
      externalId: tournamentSlug,
    });
    return (
      competition.found && (await this.competitions.hasTeams(competition.id))
    );
  }
}
