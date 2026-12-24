import type { ImportError, ImportResult } from '@blood-bowl-tracker/import';
import {
  CoachesImportService,
  ExternalSystemBootstrapService,
  ImportResultService,
  NAF_EXTERNAL_SYSTEM,
  NAME_EXTERNAL_SYSTEM,
  NameExternalIdService,
  TP_EXTERNAL_SYSTEM,
} from '@blood-bowl-tracker/import';
import type { TpCoach } from '@blood-bowl-tracker/parse-tp';
import { InscriptionsParserService } from '@blood-bowl-tracker/parse-tp';
import { Injectable } from '@nestjs/common';

import type { TpSourceFile } from '../source/tp-source-reader';
import { TpSourceReader } from '../source/tp-source-reader';

/** External system db ids resolved during bootstrap, in TP/Name/NAF order. */
interface SystemIds {
  tp: number;
  name: number;
  naf: number;
}

@Injectable()
export class TpCoachesImportService {
  constructor(
    private readonly sourceReader: TpSourceReader,
    private readonly inscriptionsParser: InscriptionsParserService,
    private readonly coachesImport: CoachesImportService,
    private readonly externalSystemBootstrap: ExternalSystemBootstrapService,
    private readonly nameExternalId: NameExternalIdService,
    private readonly importResults: ImportResultService,
  ) {}

  /**
   * Import every coach registered to a TP competition. Coaches come from each
   * competition's `inscriptions_<slug>_inscriptions.json` file (streamed via
   * TpSourceReader, which reads no other files), deduped globally by TP's
   * stable `player.id`, and upserted under three external systems: TP
   * (canonical, keyed by `player.id`), Name (keyed by the coach's name), and —
   * only when a NAF number is present — NAF (keyed by the stringified number).
   * An inscriptions file that is not valid JSON or does not parse is recorded
   * and the scan continues; a throw from the walk itself is recorded and
   * coaches found so far are still imported. Idempotent.
   *
   * Each coach's DB id is not returned here. The server-side roster import
   * (`TpTeamUpsertService`) does not consume it either — it upserts a team's
   * coach independently, from the roster file's own coach id and name.
   */
  async importCoaches(): Promise<{
    result: ImportResult;
  }> {
    let imported = 0;
    const errors: ImportError[] = [];

    const systemNames = [
      TP_EXTERNAL_SYSTEM,
      NAME_EXTERNAL_SYSTEM,
      NAF_EXTERNAL_SYSTEM,
    ];
    const bootstrap = await this.externalSystemBootstrap.bootstrap(systemNames);
    if (!bootstrap.ok) {
      errors.push(bootstrap.error);
      return { result: this.importResults.result({ imported, errors }) };
    }
    const [tp, name, naf] = bootstrap.ids;
    const systemIds: SystemIds = { tp, name, naf };

    const coaches = await this.collectCoaches(errors);
    const seen = new Set<string>();
    for (const coach of coaches) {
      if (seen.has(coach.id)) {
        continue;
      }
      seen.add(coach.id);
      const upserted = await this.coachesImport.upsert(
        {
          name: coach.name,
          externalIds: this.buildExternalIds(coach, systemIds),
        },
        errors,
      );
      if (upserted) {
        imported += 1;
      }
    }

    return { result: this.importResults.result({ imported, errors }) };
  }

  /**
   * Single streaming pass over every inscriptions file, parsing each into
   * coaches. A file that is not valid JSON or does not parse is recorded and
   * skipped; a throw from the walk itself (e.g. a missing era directory) is
   * recorded and the coaches collected so far returned — mirroring
   * TpCompetitionSourcesService.collectGroups.
   */
  private async collectCoaches(errors: ImportError[]): Promise<TpCoach[]> {
    const coaches: TpCoach[] = [];
    try {
      for await (const file of this.sourceReader.filesOfType(
        'inscriptions',
        (unreadable) =>
          errors.push(this.unparsable(unreadable, unreadable.error)),
      )) {
        try {
          coaches.push(...this.inscriptionsParser.parseCoaches(file.content));
        } catch (error) {
          errors.push(this.unparsable(file, error));
        }
      }
    } catch (error) {
      errors.push(
        this.importResults.error({
          item: { scan: 'inscriptions files' },
          message:
            'Could not complete the inscriptions file scan: ' +
            `${error instanceof Error ? error.message : String(error)}`,
        }),
      );
    }
    return coaches;
  }

  private unparsable(
    file: Pick<TpSourceFile, 'era' | 'competition' | 'folder' | 'filename'>,
    error: unknown,
  ): ImportError {
    return this.importResults.error({
      item: {
        era: file.era,
        competition: file.competition,
        filename: file.filename,
      },
      message:
        `Could not parse inscriptions file "${file.filename}" in ` +
        `"${file.folder}": ` +
        `${error instanceof Error ? error.message : String(error)}`,
    });
  }

  /** TP + Name external ids always; NAF only when the coach has a nafNumber. */
  private buildExternalIds(coach: TpCoach, systemIds: SystemIds) {
    const externalIds = [
      { externalSystemId: systemIds.tp, externalId: coach.id },
      {
        externalSystemId: systemIds.name,
        externalId: this.nameExternalId.forCoach(coach.name),
      },
    ];
    if (coach.nafNumber !== undefined) {
      externalIds.push({
        externalSystemId: systemIds.naf,
        externalId: String(coach.nafNumber),
      });
    }
    return externalIds;
  }
}
