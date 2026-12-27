import { Injectable } from '@nestjs/common';

import type {
  ScratchCandidate,
  ScratchEntry,
  ScratchGroups,
} from './scratch-file-types';

/**
 * Sorts scan candidates into the groups `local-hygiene` presents. An untracked
 * file in the main checkout comes first because it may be stray session work
 * (`wrap-up` treats it that way), not scratch, even inside a report directory.
 */
@Injectable()
export class ScratchGroupingService {
  group(candidates: readonly ScratchCandidate[]): ScratchGroups {
    const scratch: ScratchEntry[] = [];
    const regenerable: ScratchEntry[] = [];
    const mainUntracked: ScratchEntry[] = [];
    for (const candidate of candidates) {
      const entry: ScratchEntry = {
        checkout: candidate.checkout,
        path: candidate.path,
        kind: candidate.kind,
        sizeBytes: candidate.sizeBytes,
      };
      if (candidate.checkout === 'main' && candidate.status === '??') {
        mainUntracked.push(entry);
      } else if (this.isRegenerable(candidate.path)) {
        regenerable.push(entry);
      } else {
        scratch.push(entry);
      }
    }
    return { scratch, regenerable, mainUntracked };
  }

  /**
   * Generated reports a later run recreates: a review tool's `output/`,
   * SchemaSpy's output, and mutation testing's reports and temp directory.
   */
  isRegenerable(path: string): boolean {
    const segments = path.replace(/\/+$/v, '').split('/');
    if (
      segments[0] === 'tools' &&
      (segments[1] ?? '').startsWith('review-') &&
      segments[2] === 'output'
    ) {
      return true;
    }
    if (segments[0] === 'docs' && segments[1] === 'schemaspy-output') {
      return true;
    }
    if (segments.includes('.stryker-tmp')) {
      return true;
    }
    return segments.some(
      (segment, index) =>
        segment === 'reports' && segments[index + 1] === 'mutation',
    );
  }
}
