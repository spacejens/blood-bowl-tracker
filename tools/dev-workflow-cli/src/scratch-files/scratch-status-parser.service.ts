import { Injectable } from '@nestjs/common';

import type { StatusEntry } from './scratch-file-types';

/**
 * Parses `git status --porcelain -z` output. With `-z` each entry is
 * `XY <path>` terminated by NUL, paths are never quoted, and a rename or copy
 * entry is followed by its source path as a separate field, which is skipped
 * so it is never read as an entry of its own.
 */
@Injectable()
export class ScratchStatusParserService {
  /** Only untracked (`??`) and ignored (`!!`) entries, in output order. */
  parse(stdout: string): readonly StatusEntry[] {
    const entries: StatusEntry[] = [];
    let skipSourcePath = false;
    for (const field of stdout.split('\0')) {
      if (skipSourcePath) {
        skipSourcePath = false;
        continue;
      }
      const status = field.slice(0, 2);
      if (status.includes('R') || status.includes('C')) {
        skipSourcePath = true;
        continue;
      }
      if ((status === '??' || status === '!!') && field.length > 3) {
        entries.push({ status, path: field.slice(3) });
      }
    }
    return entries;
  }
}
