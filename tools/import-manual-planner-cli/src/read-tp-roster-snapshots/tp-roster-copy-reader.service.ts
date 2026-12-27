import {
  RosterParserService,
  type TpRoster,
} from '@blood-bowl-tracker/parse-tp';
import {
  TpFileNameService,
  TpIdOrderService,
} from '@blood-bowl-tracker/read-tp-files';
import { Injectable } from '@nestjs/common';

/** One (era directory, roster id) group of roster copies. */
export interface TpRosterCopyLocation {
  /** The era directory: the first segment of the source path. */
  readonly era: string;
  readonly rosterId: string;
}

/** One downloaded copy of a roster, as the TP import chooses between them. */
export interface TpRosterCopy extends TpRosterCopyLocation {
  /**
   * The team's old numeric id, read from its image file, when its own id is
   * a UUID and the image names one; groups it with copies read under that id.
   */
  readonly legacyId?: string;
  /** The file's path relative to the TP data directory. */
  readonly source: string;
  /** When its newest listed match finished; undefined when none did. */
  readonly finishedAt: Date | undefined;
  /** The TP player (line-up) ids it lists, in TP id order. */
  readonly playerIds: readonly string[];
}

export type ReadRosterCopyResult =
  | { kind: 'copy'; copy: TpRosterCopy }
  | { kind: 'unreadable'; location: TpRosterCopyLocation; reason: string };

/**
 * Reads what tells one downloaded roster copy apart from the others of its
 * roster: its era directory, roster id, players and the instant its newest
 * match finished. It parses the copy with packages/parse-tp's
 * RosterParserService, as tools/import-tp's RosterCollectionService does,
 * so a copy the TP import drops as unparseable is unreadable here too,
 * located by its path so its group can still be marked.
 */
@Injectable()
export class TpRosterCopyReaderService {
  constructor(
    private readonly parser: RosterParserService,
    private readonly names: TpFileNameService,
    private readonly idOrder: TpIdOrderService,
  ) {}

  read(input: { source: string; content: unknown }): ReadRosterCopyResult {
    const location = this.locate(input.source);
    let roster: TpRoster;
    try {
      roster = this.parser.parse(input.content);
    } catch (error) {
      return {
        kind: 'unreadable',
        location,
        reason: error instanceof Error ? error.message : String(error),
      };
    }
    return {
      kind: 'copy',
      copy: {
        era: location.era,
        rosterId: roster.id,
        ...(roster.legacyId === undefined ? {} : { legacyId: roster.legacyId }),
        source: input.source,
        finishedAt: roster.lastMatchFinishedAt,
        playerIds: roster.players
          .map((player) => String(player.id))
          .sort((a, b) => this.idOrder.compare(a, b)),
      },
    };
  }

  /** The group a copy belongs to, from its path alone. */
  locate(source: string): TpRosterCopyLocation {
    const fileName = source.slice(source.lastIndexOf('/') + 1);
    const kind = this.names.classify(fileName);
    return {
      // The directory before the first slash, or the whole path when it has none.
      era: source.replace(/\/.*$/sv, ''),
      rosterId: kind.kind === 'rosters' ? kind.rosterId : source,
    };
  }
}
