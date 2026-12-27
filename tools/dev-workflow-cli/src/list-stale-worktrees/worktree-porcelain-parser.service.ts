import { Injectable } from '@nestjs/common';

export interface WorktreeListEntry {
  readonly path: string;
  /** Short branch name; undefined for a detached HEAD. */
  readonly branch: string | undefined;
  readonly prunable: boolean;
  /** Lock reason; an empty string for a lock without one; undefined if unlocked. */
  readonly locked: string | undefined;
}

const WORKTREE = 'worktree ';
const BRANCH = 'branch ';
const LOCKED = 'locked';

/** Parses `git worktree list --porcelain` output. Pure. */
@Injectable()
export class WorktreePorcelainParserService {
  parse(stdout: string): readonly WorktreeListEntry[] {
    const entries: WorktreeListEntry[] = [];
    for (const block of stdout.split(/\n\s*\n/v)) {
      const lines = block
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line !== '');
      const pathLine = lines.find((line) => line.startsWith(WORKTREE));
      if (pathLine === undefined) {
        continue;
      }
      const lockedLine = lines.find(
        (line) => line === LOCKED || line.startsWith(`${LOCKED} `),
      );
      const branchLine = lines.find((line) => line.startsWith(BRANCH));
      entries.push({
        path: pathLine.slice(WORKTREE.length),
        branch:
          branchLine === undefined
            ? undefined
            : branchLine.slice(BRANCH.length).replace(/^refs\/heads\//v, ''),
        prunable: lines.some(
          (line) => line === 'prunable' || line.startsWith('prunable '),
        ),
        locked:
          lockedLine === undefined
            ? undefined
            : lockedLine.slice(LOCKED.length).trim(),
      });
    }
    return entries;
  }
}
