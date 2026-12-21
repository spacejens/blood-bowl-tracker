import { join } from 'node:path';

import {
  GitRootsService,
  ProcessRunnerService,
} from '@blood-bowl-tracker/dev-workflow-shared';
import { Injectable } from '@nestjs/common';

import {
  ExpandDirectoryOptions,
  ScratchDirectoryExpanderService,
} from './scratch-directory-expander.service';
import { ScratchExclusionsService } from './scratch-exclusions.service';
import { ScratchFileSystemService } from './scratch-file-system.service';
import type {
  ScratchCandidate,
  ScratchCheckoutRoot,
  ScratchScan,
} from './scratch-file-types';
import { ScratchStatusParserService } from './scratch-status-parser.service';

/**
 * Lists every untracked and ignored entry of this checkout and, from a
 * worktree, of the main checkout too, minus the known exclusions. Running git
 * here, inside this process, is what lets a worktree-isolated session see the
 * main checkout at all. `--untracked-files=all` lists every untracked file
 * individually, while `--ignored=matching` reports an ignored directory as one
 * entry (`!! dir/`) instead of listing the files inside it, so the directory
 * expander can offer it as a single deletable entry.
 */
@Injectable()
export class ScratchScanService {
  constructor(
    private readonly gitRoots: GitRootsService,
    private readonly processRunner: ProcessRunnerService,
    private readonly parser: ScratchStatusParserService,
    private readonly exclusions: ScratchExclusionsService,
    private readonly expander: ScratchDirectoryExpanderService,
    private readonly fileSystem: ScratchFileSystemService,
  ) {}

  async scan(): Promise<ScratchScan> {
    const { mainRoot, worktreeRoot, isWorktree } =
      await this.gitRoots.resolve();
    const checkouts: readonly ScratchCheckoutRoot[] = isWorktree
      ? [
          { checkout: 'worktree', root: worktreeRoot },
          { checkout: 'main', root: mainRoot },
        ]
      : [{ checkout: 'main', root: mainRoot }];

    const candidates: ScratchCandidate[] = [];
    for (const checkout of checkouts) {
      candidates.push(...(await this.scanCheckout(checkout)));
    }
    return { isWorktree, mainRoot, worktreeRoot, candidates };
  }

  private async scanCheckout(
    checkoutRoot: ScratchCheckoutRoot,
  ): Promise<readonly ScratchCandidate[]> {
    const { checkout, root } = checkoutRoot;
    const result = await this.processRunner.run('git', [
      '-C',
      root,
      'status',
      '--porcelain',
      '-z',
      '--ignored=matching',
      '--untracked-files=all',
    ]);
    if (result.exitCode !== 0) {
      throw new Error(
        `git status in ${root} failed (exit ${result.exitCode}): ` +
          result.stderr.trim(),
      );
    }
    return this.parser
      .parse(result.stdout)
      .filter((entry) => !this.exclusions.isExcluded(entry.path))
      .flatMap((entry) => this.toCandidates({ checkout, root, entry }));
  }

  private toCandidates(
    options: ExpandDirectoryOptions,
  ): readonly ScratchCandidate[] {
    const { checkout, root, entry } = options;
    if (entry.path.endsWith('/')) {
      return this.expander.expand(options);
    }
    const absolutePath = join(root, entry.path);
    const facts = this.fileSystem.lstat(absolutePath);
    // Git listed a file; a directory here means the path changed since, and
    // removing it as a file would take along whatever it holds, excluded
    // paths included.
    if (facts === undefined || facts.isDirectory) {
      return [];
    }
    return [
      {
        checkout,
        status: entry.status,
        path: entry.path,
        kind: 'file',
        sizeBytes: facts.sizeBytes,
        absolutePath,
      },
    ];
  }
}
