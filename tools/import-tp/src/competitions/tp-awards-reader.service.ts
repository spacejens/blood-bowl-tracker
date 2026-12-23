import type { TpCompetitionAward } from '@blood-bowl-tracker/api-contract';
import type { ImportError } from '@blood-bowl-tracker/import';
import { ImportResultService } from '@blood-bowl-tracker/import';
import type {
  TpInscriptionTeam,
  TpParsedAward,
} from '@blood-bowl-tracker/parse-tp';
import {
  AwardsParserService,
  InscriptionsParserService,
  TpAwardTeamLinkService,
} from '@blood-bowl-tracker/parse-tp';
import type { TpFileKind } from '@blood-bowl-tracker/read-tp-files';
import { Injectable } from '@nestjs/common';

import type { TpSourceFile } from '../source/tp-source-reader';
import { TpSourceReader } from '../source/tp-source-reader';

const AWARDS_FILE_TYPE: TpFileKind['kind'] = 'awards';
const INSCRIPTIONS_FILE_TYPE: TpFileKind['kind'] = 'inscriptions';

/** One competition directory's awards. */
export interface TpDirectoryAwards {
  /** The directory on disk, relative to the data directory. */
  folder: string;
  awards: TpCompetitionAward[];
}

@Injectable()
export class TpAwardsReaderService {
  constructor(
    private readonly sourceReader: TpSourceReader,
    private readonly awardsParser: AwardsParserService,
    private readonly inscriptionsParser: InscriptionsParserService,
    private readonly awardLink: TpAwardTeamLinkService,
    private readonly importResults: ImportResultService,
  ) {}

  /**
   * Every competition directory's parsed awards, keyed by
   * `${era}::${competition}` -- the same directory key
   * TpCompetitionSourcesService groups its competitions by, which is how an
   * award is later matched to the competition it belongs to (award files
   * carry no tournament id). Each entry also names its directory on disk, for
   * messages about awards that match no competition. Each award names its team
   * by the team's current TP id, linked through the same directory's
   * inscriptions files.
   *
   * A competition with no awards file is simply absent from the map: TP only
   * writes one for a finished competition, so that is normal, not an error. A
   * malformed awards file records an error and costs that one competition its
   * awards, nothing more; a malformed inscriptions file records an error and
   * costs that directory its linking, not its awards. Either kind of file
   * that is not valid JSON records the same error, and the scan goes on with
   * the remaining files. A throw from the
   * directory walk itself (e.g. a missing era directory) is recorded and
   * whatever was collected so far is returned -- the same shape
   * TpCompetitionSourcesService.collectGroups uses.
   */
  async getAwardsByDirectory(
    errors: ImportError[],
  ): Promise<Map<string, TpDirectoryAwards>> {
    const awardsByDirectory = new Map<
      string,
      { folder: string; awards: TpParsedAward[] }
    >();
    const teamsByDirectory = new Map<string, TpInscriptionTeam[]>();
    try {
      for await (const file of this.sourceReader.filesOfType(
        [AWARDS_FILE_TYPE, INSCRIPTIONS_FILE_TYPE],
        (unreadable) =>
          errors.push(this.unparsable(unreadable, unreadable.error)),
      )) {
        const key = `${file.era}::${file.competition}`;
        try {
          // Accumulate rather than overwrite: a directory holding two files
          // of one kind would otherwise silently lose the first's entries.
          if (file.type === AWARDS_FILE_TYPE) {
            awardsByDirectory.set(key, {
              folder: file.folder,
              awards: [
                ...(awardsByDirectory.get(key)?.awards ?? []),
                ...this.awardsParser.parse(file.content),
              ],
            });
          } else {
            teamsByDirectory.set(key, [
              ...(teamsByDirectory.get(key) ?? []),
              ...this.inscriptionsParser.parseInscriptionTeams(file.content),
            ]);
          }
        } catch (error) {
          errors.push(this.unparsable(file, error));
        }
      }
    } catch (error) {
      errors.push(
        this.importResults.error({
          item: { scan: 'awards and inscriptions files' },
          message:
            'Could not complete the awards and inscriptions file scan: ' +
            `${error instanceof Error ? error.message : String(error)}`,
        }),
      );
    }
    return new Map(
      [...awardsByDirectory].map(([key, { folder, awards }]) => [
        key,
        {
          folder,
          awards: this.awardLink.link({
            awards,
            inscriptionTeams: teamsByDirectory.get(key) ?? [],
          }),
        },
      ]),
    );
  }

  private unparsable(
    file: Pick<
      TpSourceFile,
      'era' | 'competition' | 'folder' | 'type' | 'filename'
    >,
    error: unknown,
  ): ImportError {
    return this.importResults.error({
      item: {
        era: file.era,
        competition: file.competition,
        filename: file.filename,
      },
      message:
        `Could not parse ${file.type} file "${file.filename}" in ` +
        `"${file.folder}": ` +
        `${error instanceof Error ? error.message : String(error)}`,
    });
  }
}
