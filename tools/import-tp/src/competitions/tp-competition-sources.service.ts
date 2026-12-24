import type {
  ImportError,
  ImportResult,
  ResolvedReferences,
} from '@blood-bowl-tracker/import';
import {
  ExternalSystemBootstrapService,
  ImportResultService,
  ReferenceLookupService,
  ResolvedReferencesService,
  TP_EXTERNAL_SYSTEM,
  TP_EXTERNAL_SYSTEM_NAME,
} from '@blood-bowl-tracker/import';
import type { TpMatch, TpTournament } from '@blood-bowl-tracker/parse-tp';
import {
  MatchParserService,
  TournamentParserService,
} from '@blood-bowl-tracker/parse-tp';
import { Injectable } from '@nestjs/common';

import { EraDataConfigService } from '../eras/era-data-config.service';
import type {
  TpSourceFile,
  TpUnreadableSourceFile,
} from '../source/tp-source-reader';
import { TpSourceReader } from '../source/tp-source-reader';

/**
 * The kinds of file whose own scan reports one that is not valid JSON: the
 * awards reader, the coaches import and the roster collection. This scan reads
 * every file, so it reports all the others.
 */
const REPORTED_BY_ANOTHER_SCAN: ReadonlySet<TpSourceFile['type']> = new Set<
  TpSourceFile['type']
>(['awards', 'inscriptions', 'rosters']);

/** One valid competition directory, ready to import. */
export interface TpCompetitionSource {
  tournament: TpTournament;
  /** The era's configured name, which is also its TP external id. */
  era: string;
  /** The competition directory's name. */
  competition: string;
  /** The tournament's slug, from its base tournament file's name. */
  slug: string;
  /** The era's database id. */
  eraId: number;
}

/** What {@link TpCompetitionSourcesService.collect} found. */
export interface CollectedCompetitionSources {
  /** Scan, parse and validation failures; the collector imports nothing. */
  result: ImportResult;
  /** The TP external system's database id; undefined when it could not be set up. */
  tpSystemId: number | undefined;
  /**
   * Each valid competition directory, by its tournament's TP id. A tournament
   * that several directories carry is left out.
   */
  competitionsByTpId: Map<number, TpCompetitionSource>;
  /** The parsed matches of each competition in `competitionsByTpId`, by TP id. */
  matchesByCompetitionTpId: Map<number, TpMatch[]>;
  /**
   * The parsed matches of the competitions left out because several
   * directories carry them. They are not imported, but their sides still tell
   * which old numeric team ids belong to which UUIDs.
   */
  skippedMatches: TpMatch[];
  /**
   * The TP ids of the competitions with a match file that is not valid JSON
   * or did not parse, so whose parsed matches are not all of them.
   */
  incompleteCompetitionTpIds: Set<number>;
}

/** One competition's files, accumulated during the single streaming pass. */
interface CompetitionGroup {
  era: string;
  competition: string;
  /** The directory on disk, relative to the data directory. */
  folder: string;
  tournamentContent?: unknown;
  slug?: string;
  matches: TpMatch[];
  /** Whether a match file is unreadable or unparsed, so not in `matches`. */
  matchMissing: boolean;
  /** Whether the base tournament file is not valid JSON; already reported. */
  tournamentUnreadable: boolean;
}

/** A parsed tournament and every directory that carries it. */
interface TournamentLocations {
  /** As parsed from the first of the directories. */
  tournament: TpTournament;
  /** Each directory, relative to the data directory. */
  folders: string[];
  /** The parsed matches of all those directories. */
  matches: TpMatch[];
}

interface ValidateGroupOptions {
  group: CompetitionGroup;
  eraIds: ResolvedReferences;
  tpSystemId: number;
  errors: ImportError[];
  /** Gains the group's TP id when a match file is unreadable or unparsed. */
  incompleteCompetitionTpIds: Set<number>;
  /** Gains the group's directory, under its TP id, once its tournament parses. */
  locationsByTpId: Map<number, TournamentLocations>;
}

interface AddMatchOptions {
  group: CompetitionGroup;
  file: TpSourceFile;
  errors: ImportError[];
}

@Injectable()
export class TpCompetitionSourcesService {
  constructor(
    private readonly sourceReader: TpSourceReader,
    private readonly tournamentParser: TournamentParserService,
    private readonly matchParser: MatchParserService,
    private readonly externalSystemBootstrap: ExternalSystemBootstrapService,
    private readonly importResults: ImportResultService,
    private readonly eraDataConfig: EraDataConfigService,
    private readonly lookup: ReferenceLookupService,
    private readonly resolvedReferences: ResolvedReferencesService,
  ) {}

  /**
   * Scans every competition directory once, before anything else is
   * imported. TP's match files carry no tournament id, so the directory is
   * the only association between a match and its competition. The parsed
   * matches feed the team-key and match-snapshot passes long before the
   * competitions themselves are imported, by TpCompetitionsImportService,
   * after the rosters. Writes nothing but the TP external system.
   */
  async collect(): Promise<CollectedCompetitionSources> {
    const errors: ImportError[] = [];
    const competitionsByTpId = new Map<number, TpCompetitionSource>();
    const matchesByCompetitionTpId = new Map<number, TpMatch[]>();
    const incompleteCompetitionTpIds = new Set<number>();
    const skippedMatches: TpMatch[] = [];
    const collected = (
      tpSystemId: number | undefined,
    ): CollectedCompetitionSources => ({
      result: this.importResults.result({ imported: 0, errors }),
      tpSystemId,
      competitionsByTpId,
      matchesByCompetitionTpId,
      skippedMatches,
      incompleteCompetitionTpIds,
    });

    const bootstrap = await this.externalSystemBootstrap.bootstrap([
      TP_EXTERNAL_SYSTEM,
    ]);
    if (!bootstrap.ok) {
      errors.push(bootstrap.error);
      return collected(undefined);
    }
    const [tpSystemId] = bootstrap.ids;

    let eraNames: string[];
    try {
      eraNames = this.eraDataConfig.getEras().map((era) => era.name);
    } catch (error) {
      errors.push(
        this.importResults.error({
          item: { externalSystems: [TP_EXTERNAL_SYSTEM_NAME] },
          message: error instanceof Error ? error.message : String(error),
        }),
      );
      return collected(tpSystemId);
    }
    const eraIds = await this.lookup.lookupMap(
      'era',
      eraNames.map((name) => ({
        externalSystemId: tpSystemId,
        externalId: name,
      })),
    );
    this.resolvedReferences.recordTransportFailure(eraIds, errors);

    const groups = await this.collectGroups(errors);
    const locationsByTpId = new Map<number, TournamentLocations>();
    for (const group of groups.values()) {
      const source = this.validateGroup({
        group,
        eraIds,
        tpSystemId,
        errors,
        incompleteCompetitionTpIds,
        locationsByTpId,
      });
      if (source === undefined) {
        continue;
      }
      competitionsByTpId.set(source.tournament.id, source);
      matchesByCompetitionTpId.set(source.tournament.id, group.matches);
    }

    // Which of the directories is right cannot be told, so none is imported.
    for (const [tpId, { tournament, folders, matches }] of locationsByTpId) {
      if (folders.length < 2) {
        continue;
      }
      competitionsByTpId.delete(tpId);
      matchesByCompetitionTpId.delete(tpId);
      skippedMatches.push(...matches);
      errors.push(this.duplicateError(tournament, folders));
    }
    return collected(tpSystemId);
  }

  /** The error for a tournament that more than one directory carries. */
  private duplicateError(
    tournament: TpTournament,
    folders: string[],
  ): ImportError {
    const names = folders.map((folder) => `"${folder}"`).join(', ');
    return this.importResults.error({
      item: tournament,
      message:
        `Skipping competition "${tournament.name}" (TP id ${tournament.id}): ` +
        `more than one folder holds it: ${names}. ` +
        'Correct the data so only one folder holds the competition.',
    });
  }

  /**
   * Single streaming pass over every source file, grouped by
   * `${era}::${competition}`. Base tournament files supply each group's
   * tournamentContent, and match files are parsed onto the group. A match
   * file that does not parse, and any file that is not valid JSON, is recorded
   * and the scan goes on. A throw from files() (e.g. a missing era directory)
   * is recorded and the groups collected so far are returned.
   */
  private async collectGroups(
    errors: ImportError[],
  ): Promise<Map<string, CompetitionGroup>> {
    const groups = new Map<string, CompetitionGroup>();
    try {
      for await (const file of this.sourceReader.files((unreadable) =>
        this.addUnreadable(
          this.groupOf(groups, unreadable),
          unreadable,
          errors,
        ),
      )) {
        const group = this.groupOf(groups, file);
        const slug =
          file.type === 'tournament'
            ? this.sourceReader.baseTournamentSlug(file.filename)
            : undefined;
        if (slug !== undefined) {
          group.tournamentContent = file.content;
          group.slug = slug;
        } else if (file.type === 'match') {
          this.addMatch({ group, file, errors });
        }
      }
    } catch (error) {
      errors.push(
        this.importResults.error({
          item: { scan: 'competition files' },
          message:
            'Could not complete the competition file scan: ' +
            `${error instanceof Error ? error.message : String(error)}`,
        }),
      );
    }
    return groups;
  }

  /** The file's group, added to `groups` when it is the directory's first. */
  private groupOf(
    groups: Map<string, CompetitionGroup>,
    file: Pick<TpSourceFile, 'era' | 'competition' | 'folder'>,
  ): CompetitionGroup {
    const key = `${file.era}::${file.competition}`;
    const known = groups.get(key);
    if (known !== undefined) {
      return known;
    }
    const group: CompetitionGroup = {
      era: file.era,
      competition: file.competition,
      folder: file.folder,
      matches: [],
      matchMissing: false,
      tournamentUnreadable: false,
    };
    groups.set(key, group);
    return group;
  }

  /**
   * Record a file that is not valid JSON, unless another scan reports its
   * kind, and mark what its group lacks because of it.
   */
  private addUnreadable(
    group: CompetitionGroup,
    file: TpUnreadableSourceFile,
    errors: ImportError[],
  ): void {
    if (REPORTED_BY_ANOTHER_SCAN.has(file.type)) {
      return;
    }
    if (file.type === 'match') {
      group.matchMissing = true;
    } else if (this.sourceReader.baseTournamentSlug(file.filename)) {
      group.tournamentUnreadable = true;
    }
    errors.push(this.unparsable(file, file.error));
  }

  /** Parse one match file onto the group, recording a parse failure. */
  private addMatch({ group, file, errors }: AddMatchOptions): void {
    try {
      group.matches.push(this.matchParser.parse(file.content));
    } catch (error) {
      group.matchMissing = true;
      errors.push(this.unparsable(file, error));
    }
  }

  private unparsable(
    file: Pick<
      TpSourceFile,
      'era' | 'competition' | 'folder' | 'type' | 'filename'
    >,
    error: unknown,
  ): ImportError {
    const label = file.type === 'other' ? 'unrecognised' : file.type;
    return this.importResults.error({
      item: {
        era: file.era,
        competition: file.competition,
        filename: file.filename,
      },
      message:
        `Could not parse ${label} file "${file.filename}" in ` +
        `"${file.folder}": ` +
        `${error instanceof Error ? error.message : String(error)}`,
    });
  }

  /**
   * Validate one group into a competition source, or record a skip error and
   * return undefined. The group needs a parsable base tournament file, at
   * least one dated match, and an era with a known database id. Its directory
   * is recorded under the tournament's TP id even when the group is skipped
   * after parsing, since it still carries that tournament.
   */
  private validateGroup({
    group,
    eraIds,
    tpSystemId,
    errors,
    incompleteCompetitionTpIds,
    locationsByTpId,
  }: ValidateGroupOptions): TpCompetitionSource | undefined {
    // The slug and the content are always assigned together.
    if (group.slug === undefined) {
      if (group.tournamentUnreadable) {
        // Already reported as unreadable; it is there, so it is not missing.
        return undefined;
      }
      errors.push(
        this.importResults.error({
          item: { era: group.era, competition: group.competition },
          message:
            `Skipping competition in "${group.folder}": no base tournament file ` +
            '(tournament_<slug>.json) was found.',
        }),
      );
      return undefined;
    }

    let tournament: TpTournament;
    try {
      tournament = this.tournamentParser.parse(group.tournamentContent);
    } catch (error) {
      errors.push(
        this.importResults.error({
          item: { era: group.era, competition: group.competition },
          message:
            `Skipping competition in "${group.folder}": ` +
            `${error instanceof Error ? error.message : String(error)}`,
        }),
      );
      return undefined;
    }

    const known = locationsByTpId.get(tournament.id);
    if (known === undefined) {
      locationsByTpId.set(tournament.id, {
        tournament,
        folders: [group.folder],
        matches: [...group.matches],
      });
    } else {
      known.folders.push(group.folder);
      known.matches.push(...group.matches);
    }

    if (group.matchMissing) {
      incompleteCompetitionTpIds.add(tournament.id);
    }

    if (group.matches.length === 0) {
      errors.push(
        this.importResults.error({
          item: tournament,
          message:
            `Skipping competition "${tournament.name}" in "${group.folder}": ` +
            'no dated matches found.',
        }),
      );
      return undefined;
    }

    const eraId = eraIds.get(
      this.lookup.keyOf({
        externalSystemId: tpSystemId,
        externalId: group.era,
      }),
    );
    if (eraId === undefined) {
      errors.push(
        this.resolvedReferences.unresolvedError(
          eraIds,
          this.importResults.error({
            item: tournament,
            message:
              `Skipping competition "${tournament.name}" in "${group.folder}": its ` +
              `era "${group.era}" has no known database id — the era may not ` +
              'be imported yet.',
          }),
        ),
      );
      return undefined;
    }
    return {
      tournament,
      era: group.era,
      competition: group.competition,
      slug: group.slug,
      eraId,
    };
  }
}
