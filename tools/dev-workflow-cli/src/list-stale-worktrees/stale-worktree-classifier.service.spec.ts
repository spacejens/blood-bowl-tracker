import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { StaleWorktreeClassifierService } from './stale-worktree-classifier.service';
import type {
  BranchFacts,
  StaleWorktreeClassification,
} from './stale-worktree-types';

const base: BranchFacts = {
  branch: 'b',
  worktreePath: '/wt/b',
  missingDirectory: false,
  locked: undefined,
  pullRequest: undefined,
  dirty: false,
  commitsNotOnMain: 0,
  unpushedCommits: 0,
};
const merged = { number: 7, state: 'MERGED' } as const;
const closed = { number: 7, state: 'CLOSED' } as const;
const open = { number: 7, state: 'OPEN' } as const;

describe('StaleWorktreeClassifierService', () => {
  let service: StaleWorktreeClassifierService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [StaleWorktreeClassifierService],
    }).compile();
    service = moduleRef.get(StaleWorktreeClassifierService);
  });

  it.each<[string, Partial<BranchFacts>, StaleWorktreeClassification]>([
    [
      'a locked worktree, even when clean with no PR',
      { locked: 'claude agent (pid 7)' },
      { bucket: 'kept', reason: 'locked: claude agent (pid 7)' },
    ],
    [
      'a locked worktree without a reason, even with a merged PR',
      { locked: '', pullRequest: merged },
      { bucket: 'kept', reason: 'locked' },
    ],
    [
      'a locked worktree whose directory is missing',
      { locked: 'x', missingDirectory: true },
      { bucket: 'kept', reason: 'locked: x' },
    ],
    [
      'a missing worktree directory',
      { missingDirectory: true, pullRequest: merged },
      {
        bucket: 'needsDecision',
        reason:
          'the worktree directory no longer exists; git worktree prune clears it',
      },
    ],
    [
      'a detached HEAD',
      { branch: undefined },
      {
        bucket: 'needsDecision',
        reason: 'detached HEAD: no branch to tie to a pull request',
      },
    ],
    [
      'an open PR, even with local changes',
      {
        pullRequest: open,
        dirty: true,
        commitsNotOnMain: 2,
        unpushedCommits: 2,
      },
      { bucket: 'kept', reason: 'PR #7 is open' },
    ],
    [
      'a merged PR with a dirty tree',
      { pullRequest: merged, dirty: true },
      {
        bucket: 'needsDecision',
        reason: 'the worktree has uncommitted changes',
      },
    ],
    [
      'a merged PR, clean and contained in origin/main',
      { pullRequest: merged },
      {
        bucket: 'removable',
        reason: 'PR #7 merged and the branch is contained in origin/main',
      },
    ],
    [
      'a closed PR with nothing outside origin/main',
      { pullRequest: closed },
      {
        bucket: 'removable',
        reason:
          'PR #7 closed and the branch has no commits outside origin/main',
      },
    ],
    [
      'no PR and nothing outside origin/main',
      {},
      {
        bucket: 'removable',
        reason: 'no PR and no commits outside origin/main',
      },
    ],
    [
      'a merged PR with later commits not in origin/main',
      { pullRequest: merged, commitsNotOnMain: 3 },
      {
        bucket: 'needsDecision',
        reason: 'PR #7 merged, but 3 commit(s) are not in origin/main',
      },
    ],
    [
      'a closed, unmerged PR with work not in origin/main',
      { pullRequest: closed, commitsNotOnMain: 3 },
      {
        bucket: 'needsDecision',
        reason: 'PR #7 closed unmerged with 3 commit(s) not in origin/main',
      },
    ],
    [
      'no PR and unpushed work',
      { commitsNotOnMain: 3, unpushedCommits: 1 },
      {
        bucket: 'needsDecision',
        reason: 'no PR; 3 commit(s) not in origin/main, 1 not pushed',
      },
    ],
    [
      'no PR and pushed work',
      { commitsNotOnMain: 3, unpushedCommits: 0 },
      {
        bucket: 'kept',
        reason: 'no PR; 3 commit(s) not in origin/main, all pushed',
      },
    ],
  ])('classifies %s', (_label, overrides, expected) => {
    expect(service.classify({ ...base, ...overrides })).toEqual(expected);
  });
});
