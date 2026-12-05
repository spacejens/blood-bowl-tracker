import { copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';

import { TP_FILE_EXTENSION } from '@blood-bowl-tracker/read-tp-files';
import { Injectable } from '@nestjs/common';

/** Options for {@link FileSystemService.copyJsonFile}. */
export interface CopyJsonFileOptions {
  /** The folder (under `data/`) the file was already written to. */
  fromDir: string;
  /** The folder (under `data/`) to copy it into. */
  toDir: string;
  /** The name the file was written under, as given to `writeJsonFile`. */
  fileName: string;
}

@Injectable()
export class FileSystemService {
  mkdir(dirName: string): void {
    const fullDirName = this.outputDir() + dirName;
    console.log(`Creating directory ${fullDirName}`);
    if (!existsSync(fullDirName)) {
      mkdirSync(fullDirName, { recursive: true });
    }
  }

  writeJsonFile(dirName: string, fileName: string, contents: unknown): void {
    const fullFileName = this.filePath(dirName, fileName);
    console.log(`Writing file ${fullFileName}`);
    writeFileSync(fullFileName, JSON.stringify(contents, null, 2));
  }

  /**
   * Copies a file `writeJsonFile` already wrote into another folder, under
   * the same name, so that folder holds the same file without TP being
   * asked for it again.
   */
  copyJsonFile({ fromDir, toDir, fileName }: CopyJsonFileOptions): void {
    const from = this.filePath(fromDir, fileName);
    const to = this.filePath(toDir, fileName);
    console.log(`Copying file ${from} to ${to}`);
    copyFileSync(from, to);
  }

  /** The data file for `fileName` in `dirName`: slashes become underscores. */
  private filePath(dirName: string, fileName: string): string {
    return (
      this.outputDir() +
      dirName +
      '/' +
      fileName.replaceAll('/', '_') +
      TP_FILE_EXTENSION
    );
  }

  /**
   * Fixed output root. One folder per competition already identifies the
   * tournament, so no configurable subdirectory is needed; this mirrors
   * `tools/import-tp/data/<era>/<competition>/` one level down.
   */
  private outputDir(): string {
    return 'data/';
  }
}
