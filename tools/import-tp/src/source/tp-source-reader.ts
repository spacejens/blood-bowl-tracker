import { basename, dirname, join } from 'node:path';

import type { TpFileKind } from '@blood-bowl-tracker/read-tp-files';
import {
  TpFileNameService,
  TpFilesReaderService,
} from '@blood-bowl-tracker/read-tp-files';
import { Injectable } from '@nestjs/common';

import { EraDataConfigService } from '../eras/era-data-config.service';
import { SourceConfigService } from './source-config.service';

export interface TpSourceFile {
  /** The era's configured display name (EraDataConfig.name). */
  era: string;
  /** The competition subdirectory name under the era directory. */
  competition: string;
  /**
   * The competition's directory on disk, relative to the data directory.
   * Messages name the directory by this, since the era's data subdirectory
   * need not be named after the era.
   */
  folder: string;
  /** read-tp-files' classification of the filename. */
  type: TpFileKind['kind'];
  filename: string;
  /** The JSON.parse'd file body. */
  content: unknown;
}

/** A file the reader could not read or JSON-parse. */
export interface TpUnreadableSourceFile {
  era: string;
  competition: string;
  /** As {@link TpSourceFile.folder}. */
  folder: string;
  type: TpFileKind['kind'];
  filename: string;
  error: unknown;
}

/** Called with each file that could not be read, before the walk goes on. */
export type TpUnreadableFileHandler = (file: TpUnreadableSourceFile) => void;

@Injectable()
export class TpSourceReader {
  constructor(
    private readonly sourceConfig: SourceConfigService,
    private readonly eraConfig: EraDataConfigService,
    private readonly tpFiles: TpFilesReaderService,
    private readonly names: TpFileNameService,
  ) {}

  /**
   * The slug of a base tournament file `tournament_<slug>.json` (the one
   * with no subpage); undefined for any other file.
   */
  baseTournamentSlug(filename: string): string | undefined {
    const kind = this.names.classify(filename);
    return kind.kind === 'tournament' && kind.subpage === undefined
      ? kind.slug
      : undefined;
  }

  /**
   * True for a base tournament file `tournament_<slug>.json`, the one with
   * no subpage. Shared by the eras and competitions importers.
   */
  isBaseTournamentFile(filename: string): boolean {
    return this.baseTournamentSlug(filename) !== undefined;
  }

  /**
   * Stream every `.json` file under each configured era's data subdirectory,
   * one at a time. Layout: `<dataDir>/<era.dataSubdir>/<competition>/*.json`.
   * Files are visited in sorted order. Each file's body is JSON-parsed on
   * read; only one file is held at a time.
   *
   * Given `onUnreadable`, a file that cannot be read or JSON-parsed is handed
   * to it and the walk goes on with the next file; without it, that file
   * ends the walk with its error. A missing era directory always does.
   */
  files(onUnreadable?: TpUnreadableFileHandler): AsyncIterable<TpSourceFile> {
    return this.walk(undefined, onUnreadable);
  }

  /**
   * Like {@link files}, but yields only files whose type (read-tp-files'
   * classification of the filename) is `type`, or is one of `type` when given
   * as a list. Non-matching files are skipped before they are read, so a
   * caller that needs a subset of file types -- the awards reader needs
   * `awards` and `inscriptions`, the skill-master-name scan needs `rosters`
   * and `match` -- does not pay to read and JSON-parse every file in the
   * mirror a second time.
   *
   * `onUnreadable` works as in {@link files}.
   */
  filesOfType(
    type: TpFileKind['kind'] | readonly TpFileKind['kind'][],
    onUnreadable?: TpUnreadableFileHandler,
  ): AsyncIterable<TpSourceFile> {
    return this.walk(typeof type === 'string' ? [type] : type, onUnreadable);
  }

  private async *walk(
    types?: readonly TpFileKind['kind'][],
    onUnreadable?: TpUnreadableFileHandler,
  ): AsyncIterable<TpSourceFile> {
    const dataDir = this.sourceConfig.getDataDir();
    for (const era of this.eraConfig.getEras()) {
      // dataSubdir may be `./x` or nested `a/b`: resolve it against dataDir,
      // then address the era as the last segment under its parent directory.
      const eraDir = join(dataDir, era.dataSubdir);
      const parent = dirname(eraDir);
      const eraName = basename(eraDir);
      if (!(await this.tpFiles.hasEraDirectory(parent, eraName))) {
        throw new Error(
          `Era data directory not found: ${eraDir} (configured for era "${era.name}").`,
        );
      }
      const competitions = await this.tpFiles.listCompetitions(parent, eraName);
      for (const competition of competitions) {
        const folder = join(era.dataSubdir, competition);
        const filenames = await this.tpFiles.listFiles(
          parent,
          eraName,
          competition,
        );
        for (const filename of filenames) {
          const type = this.names.classify(filename).kind;
          if (types !== undefined && !types.includes(type)) {
            continue;
          }
          let file: Awaited<ReturnType<TpFilesReaderService['readJson']>>;
          try {
            file = await this.tpFiles.readJson(parent, [
              eraName,
              competition,
              filename,
            ]);
          } catch (error) {
            if (onUnreadable === undefined) {
              throw error;
            }
            onUnreadable({
              era: era.name,
              competition,
              folder,
              type,
              filename,
              error,
            });
            continue;
          }
          if (file !== undefined) {
            yield {
              era: era.name,
              competition,
              folder,
              type,
              filename,
              content: file.content,
            };
          }
        }
      }
    }
  }
}
