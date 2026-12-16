import { Injectable } from '@nestjs/common';

import type { ListScratchFilesResult } from './scratch-file-types';
import { ScratchGroupingService } from './scratch-grouping.service';
import { ScratchScanService } from './scratch-scan.service';

/**
 * `list-scratch-files`: the scratch-file candidates of this checkout and the
 * main checkout, grouped for `local-hygiene` to present. Read-only; choosing
 * and confirming what to delete stays with the skill.
 */
@Injectable()
export class ListScratchFilesService {
  constructor(
    private readonly scan: ScratchScanService,
    private readonly grouping: ScratchGroupingService,
  ) {}

  async run(): Promise<ListScratchFilesResult> {
    const { isWorktree, mainRoot, worktreeRoot, candidates } =
      await this.scan.scan();
    return {
      isWorktree,
      mainRoot,
      worktreeRoot,
      ...this.grouping.group(candidates),
    };
  }
}
