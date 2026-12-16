import { join } from 'node:path';

import { Injectable } from '@nestjs/common';

import { ScratchExclusionsService } from './scratch-exclusions.service';
import { ScratchFileSystemService } from './scratch-file-system.service';
import type {
  ScratchCandidate,
  ScratchCheckout,
  StatusEntry,
} from './scratch-file-types';

export interface ExpandDirectoryOptions {
  readonly checkout: ScratchCheckout;
  /** Absolute root of the checkout `entry.path` is relative to. */
  readonly root: string;
  /** An ignored directory entry, its path ending with `/`. */
  readonly entry: StatusEntry;
}

interface FoundFile {
  readonly path: string;
  readonly sizeBytes: number;
}

interface WalkResult {
  readonly files: readonly FoundFile[];
  readonly containsExcluded: boolean;
}

/**
 * Git reports a wholly ignored directory as one entry, which can still hold
 * an excluded path (a `.env`, a `node_modules`). Offering such a directory
 * whole would delete what the exclusions protect, so it is reported whole
 * only when nothing under it is excluded; otherwise its other files are
 * reported one by one. Excluded subtrees are never walked.
 */
@Injectable()
export class ScratchDirectoryExpanderService {
  constructor(
    private readonly exclusions: ScratchExclusionsService,
    private readonly fileSystem: ScratchFileSystemService,
  ) {}

  expand(options: ExpandDirectoryOptions): readonly ScratchCandidate[] {
    const { checkout, root, entry } = options;
    const directory = entry.path.replace(/\/+$/, '');
    const facts = this.fileSystem.lstat(join(root, directory));
    if (facts === undefined || !facts.isDirectory) {
      return [];
    }

    const walk = this.walk(root, directory);
    if (!walk.containsExcluded) {
      return [
        {
          checkout,
          status: entry.status,
          path: `${directory}/`,
          kind: 'directory',
          sizeBytes: walk.files.reduce(
            (total, file) => total + file.sizeBytes,
            0,
          ),
          absolutePath: join(root, directory),
        },
      ];
    }
    return walk.files.map((file) => ({
      checkout,
      status: entry.status,
      path: file.path,
      kind: 'file',
      sizeBytes: file.sizeBytes,
      absolutePath: join(root, file.path),
    }));
  }

  private walk(root: string, directory: string): WalkResult {
    const files: FoundFile[] = [];
    let containsExcluded = false;
    for (const child of this.fileSystem.readDirectory(join(root, directory))) {
      const path = `${directory}/${child.name}`;
      if (this.exclusions.isExcluded(path)) {
        containsExcluded = true;
        continue;
      }
      const facts = this.fileSystem.lstat(join(root, path));
      if (facts === undefined) {
        continue;
      }
      // The listing can be stale: a child may have become a directory or a
      // symlink since. Such a path is neither walked nor offered, and it
      // keeps the parent from being offered whole, because removing the
      // parent would remove it too.
      if (facts.isDirectory !== child.isDirectory) {
        containsExcluded = true;
        continue;
      }
      if (child.isDirectory) {
        const inner = this.walk(root, path);
        files.push(...inner.files);
        containsExcluded = containsExcluded || inner.containsExcluded;
        continue;
      }
      files.push({ path, sizeBytes: facts.sizeBytes });
    }
    return { files, containsExcluded };
  }
}
